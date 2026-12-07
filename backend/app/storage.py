from __future__ import annotations

import base64
import json
import math
import os
import re
import threading
import uuid
from abc import ABC, abstractmethod
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

from app.seed_data import get_seed_tickets

SESSION_TTL_SECONDS = 2 * 60 * 60
DUPLICATE_RADIUS_METERS = 100.0
DUPLICATE_WINDOW_DAYS = 7


def haversine_meters(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Calculate great-circle distance between two coordinates in meters."""
    r = 6_371_000.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _parse_iso(ts: str) -> datetime:
    dt = datetime.fromisoformat(ts)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


_NON_RESOLVED_STATUSES = {"SUBMITTED", "UNDER_REVIEW"}


def _normalize_category(category: str) -> str:
    norm = (category or "").strip().upper()
    if norm == "OTHER":
        return "OTHER_CIVIC"
    return norm


def _match_duplicate_records(
    tickets: Any,
    category: str,
    lat: float,
    lng: float,
    now: Optional[datetime] = None,
    location_label: Optional[str] = None,
) -> list[dict[str, Any]]:
    ref_time = now or _utc_now()
    cutoff = ref_time - timedelta(days=DUPLICATE_WINDOW_DAYS)
    target_cat = _normalize_category(category)
    scored: list[tuple[str, float, dict[str, Any]]] = []
    for t in tickets:
        if not t:
            continue
        if t.get("is_sample", False):
            continue
        if t.get("status") not in _NON_RESOLVED_STATUSES:
            continue
        if _normalize_category(str(t.get("category", ""))) != target_cat:
            continue
        created_dt = _parse_iso(t["created_at"])
        if created_dt < cutoff:
            continue
        dist = haversine_meters(lat, lng, float(t["lat"]), float(t["lng"]))
        if dist <= DUPLICATE_RADIUS_METERS:
            entry = {
                "ticket_id": t["ticket_id"],
                "category": t["category"],
                "status": t["status"],
                "distance_m": round(dist, 2),
                "readable_address": t["readable_address"],
                "created_at": t["created_at"],
            }
            scored.append((t["created_at"], dist, entry))
    scored.sort(key=lambda item: (item[0], item[1]))
    return [item[2] for item in scored]


class SessionNotFoundError(Exception):
    pass


class SessionExpiredError(Exception):
    pass


class SessionAlreadyUsedError(Exception):
    pass


class InvalidStatusTransition(Exception):
    pass


_ALLOWED_STATUS_TRANSITIONS: dict[str, set[str]] = {
    "SUBMITTED": {"UNDER_REVIEW", "RESOLVED"},
    "UNDER_REVIEW": {"RESOLVED"},
    "RESOLVED": {"UNDER_REVIEW"},
}


class StorageBackend(ABC):
    @abstractmethod
    def create_session(
        self,
        analysis: dict[str, Any],
        photo_bytes: bytes,
        mime_type: str,
        ext: str,
        citizen_text: Optional[str],
    ) -> str:
        pass

    @abstractmethod
    def consume_session(self, session_id: str) -> dict[str, Any]:
        pass

    @abstractmethod
    def release_session(self, session_id: str) -> None:
        pass

    @abstractmethod
    def find_duplicates(
        self,
        category: str,
        lat: float,
        lng: float,
        now: Optional[datetime] = None,
        location_label: Optional[str] = None,
    ) -> list[dict[str, Any]]:
        pass

    def find_possible_duplicate(
        self,
        category: str,
        lat: float,
        lng: float,
        now: Optional[datetime] = None,
        location_label: Optional[str] = None,
    ) -> Optional[dict[str, Any]]:
        matches = self.find_duplicates(category, lat, lng, now=now, location_label=location_label)
        return matches[0] if matches else None

    @abstractmethod
    def create_ticket(self, ticket_data: dict[str, Any], photo_bytes: bytes, ext: str) -> dict[str, Any]:
        pass

    @abstractmethod
    def get_ticket(self, ticket_id: str) -> Optional[dict[str, Any]]:
        pass

    @abstractmethod
    def list_tickets(
        self,
        limit: int = 20,
        offset: int = 0,
        status: Optional[str] = None,
        category: Optional[str] = None,
        ward: Optional[str] = None,
        is_sample: Optional[bool] = None,
    ) -> tuple[list[dict[str, Any]], int]:
        pass

    @abstractmethod
    def update_ticket_status(
        self, ticket_id: str, new_status: str, reason: str = ""
    ) -> Optional[dict[str, Any]]:
        pass

    @abstractmethod
    def get_photo(self, ticket_id: str) -> Optional[tuple[bytes, str]]:
        pass

    @abstractmethod
    def save_resolution_verification(
        self,
        ticket_id: str,
        after_bytes: bytes,
        ext: str,
        verdict: str,
        confidence: float,
        summary: str,
    ) -> Optional[dict[str, Any]]:
        pass

    @abstractmethod
    def get_after_photo(
        self, ticket_id: str, file_name: Optional[str] = None
    ) -> Optional[tuple[bytes, str]]:
        pass


_INTERNAL_TICKET_KEYS = {"photo_file", "after_photo_file", "gcs_object", "after_gcs_object"}


def _public_ticket(record: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in record.items() if k not in _INTERNAL_TICKET_KEYS}


def _mime_from_ext(ext: str) -> str:
    clean = ext.lower().lstrip(".")
    mime_map = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp"}
    return mime_map.get(clean, "application/octet-stream")


class LocalStorage(StorageBackend):
    """JSON + filesystem storage at backend/data/store.json and backend/data/uploads/."""

    def __init__(self, data_dir: Optional[Path] = None) -> None:
        base_dir = data_dir or (Path(__file__).resolve().parent.parent / "data")
        self.data_dir = Path(base_dir)
        self.uploads_dir = self.data_dir / "uploads"
        self.store_path = self.data_dir / "store.json"
        self._lock = threading.Lock()
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.uploads_dir.mkdir(parents=True, exist_ok=True)
        self._ensure_initialized()

    def _read_store(self) -> dict[str, Any]:
        if not self.store_path.exists():
            return {"sessions": {}, "tickets": {}, "seq": 0}
        with self.store_path.open("r", encoding="utf-8") as fh:
            return json.load(fh)

    def _write_store(self, data: dict[str, Any]) -> None:
        tmp_path = self.store_path.with_suffix(".tmp")
        with tmp_path.open("w", encoding="utf-8") as fh:
            json.dump(data, fh, indent=2)
        tmp_path.replace(self.store_path)

    def _ensure_initialized(self) -> None:
        with self._lock:
            store = self._read_store()
            tickets = store.setdefault("tickets", {})
            expected_seeds = get_seed_tickets()
            expected_by_id = {seed["ticket_id"]: seed for seed in expected_seeds}
            existing_sample_ids = {tid for tid, t in tickets.items() if t.get("is_sample")}
            needs_reseed = existing_sample_ids != set(expected_by_id.keys())
            if not needs_reseed:
                for tid, expected in expected_by_id.items():
                    current = tickets.get(tid, {})
                    if (
                        current.get("ward") != expected["ward"]
                        or current.get("readable_address") != expected["readable_address"]
                        or current.get("department") != expected["department"]
                    ):
                        needs_reseed = True
                        break
            changed = False
            if needs_reseed:
                for tid in list(existing_sample_ids):
                    tickets.pop(tid, None)
                for seed in expected_seeds:
                    tickets[seed["ticket_id"]] = seed
                store.setdefault("sessions", {})
                store.setdefault("seq", 0)
                changed = True
            if self._backfill_duplicate_links(tickets):
                changed = True
            if changed:
                self._write_store(store)

    @staticmethod
    def _backfill_duplicate_links(tickets: dict[str, dict[str, Any]]) -> bool:
        """Idempotently populate possible_duplicate_of for unlinked live records."""
        ordered = sorted(
            tickets.values(),
            key=lambda item: (item.get("created_at", ""), item.get("ticket_id", "")),
        )
        prior_non_resolved: list[dict[str, Any]] = []
        changed = False
        for t in ordered:
            if not t.get("is_sample") and not t.get("possible_duplicate_of"):
                existing_ids = t.get("possible_duplicate_ids") or []
                created_dt = _parse_iso(t["created_at"])
                matches = _match_duplicate_records(
                    prior_non_resolved,
                    str(t.get("category", "")),
                    float(t["lat"]),
                    float(t["lng"]),
                    now=created_dt,
                    location_label=t.get("location_label") or t.get("readable_address"),
                )
                target_id = matches[0]["ticket_id"] if matches else (existing_ids[0] if existing_ids else None)
                if target_id:
                    t["possible_duplicate_of"] = target_id
                    t["duplicate_flag"] = True
                    if not existing_ids and matches:
                        t["possible_duplicate_ids"] = [m["ticket_id"] for m in matches]
                    changed = True
            if t.get("status") in _NON_RESOLVED_STATUSES:
                prior_non_resolved.append(t)
        return changed

    def create_session(
        self,
        analysis: dict[str, Any],
        photo_bytes: bytes,
        mime_type: str,
        ext: str,
        citizen_text: Optional[str],
    ) -> str:
        session_id = uuid.uuid4().hex
        now = _utc_now()
        expires_at = now + timedelta(seconds=SESSION_TTL_SECONDS)
        record = {
            "session_id": session_id,
            "analysis": analysis,
            "photo_b64": base64.b64encode(photo_bytes).decode("ascii"),
            "mime_type": mime_type,
            "ext": ext,
            "citizen_text": citizen_text,
            "created_at": now.isoformat(),
            "expires_at": expires_at.isoformat(),
            "used": False,
        }
        with self._lock:
            store = self._read_store()
            store.setdefault("sessions", {})[session_id] = record
            self._write_store(store)
        return session_id

    def consume_session(self, session_id: str) -> dict[str, Any]:
        with self._lock:
            store = self._read_store()
            sessions = store.get("sessions", {})
            session = sessions.get(session_id)
            if session is None:
                raise SessionNotFoundError("Analysis session not found.")
            if session.get("used"):
                raise SessionAlreadyUsedError("Analysis session already used.")
            if _utc_now() > _parse_iso(session["expires_at"]):
                raise SessionExpiredError("Analysis session expired.")
            session["used"] = True
            self._write_store(store)
            return dict(session)

    def release_session(self, session_id: str) -> None:
        with self._lock:
            store = self._read_store()
            session = store.get("sessions", {}).get(session_id)
            if session is not None:
                session["used"] = False
                self._write_store(store)

    def find_duplicates(
        self,
        category: str,
        lat: float,
        lng: float,
        now: Optional[datetime] = None,
        location_label: Optional[str] = None,
    ) -> list[dict[str, Any]]:
        with self._lock:
            store = self._read_store()
            tickets = list(store.get("tickets", {}).values())
        return _match_duplicate_records(
            tickets, category, lat, lng, now=now, location_label=location_label
        )

    def create_ticket(self, ticket_data: dict[str, Any], photo_bytes: bytes, ext: str) -> dict[str, Any]:
        with self._lock:
            store = self._read_store()
            seq = int(store.get("seq", 0)) + 1
            store["seq"] = seq
            ticket_id = f"CS-2026-{seq:06d}"
            photo_filename = f"{ticket_id}.{ext}"
            photo_path = self.uploads_dir / photo_filename
            photo_path.write_bytes(photo_bytes)

            record = {
                **ticket_data,
                "ticket_id": ticket_id,
                "photo_url": f"/complaints/{ticket_id}/photo",
                "photo_file": photo_filename,
            }
            store.setdefault("tickets", {})[ticket_id] = record
            try:
                self._write_store(store)
            except Exception:
                photo_path.unlink(missing_ok=True)
                raise
            return _public_ticket(record)

    def get_ticket(self, ticket_id: str) -> Optional[dict[str, Any]]:
        with self._lock:
            store = self._read_store()
            t = store.get("tickets", {}).get(ticket_id)
            if t is None:
                return None
            return _public_ticket(t)

    def list_tickets(
        self,
        limit: int = 20,
        offset: int = 0,
        status: Optional[str] = None,
        category: Optional[str] = None,
        ward: Optional[str] = None,
        is_sample: Optional[bool] = None,
    ) -> tuple[list[dict[str, Any]], int]:
        with self._lock:
            store = self._read_store()
            tickets_map = store.setdefault("tickets", {})
            if any(not t.get("is_sample") and not t.get("possible_duplicate_of") for t in tickets_map.values()):
                if self._backfill_duplicate_links(tickets_map):
                    self._write_store(store)
            items = list(tickets_map.values())

        filtered: list[dict[str, Any]] = []
        for t in items:
            if status is not None and t.get("status") != status:
                continue
            if category is not None and t.get("category") != category:
                continue
            if ward is not None and t.get("ward", "").lower() != ward.lower():
                continue
            if is_sample is not None and bool(t.get("is_sample")) != is_sample:
                continue
            filtered.append(_public_ticket(t))

        filtered.sort(key=lambda x: x["created_at"], reverse=True)
        total = len(filtered)
        return filtered[offset : offset + limit], total

    def update_ticket_status(
        self, ticket_id: str, new_status: str, reason: str = ""
    ) -> Optional[dict[str, Any]]:
        now_iso = _utc_now().isoformat()
        clean_reason = (reason or "").strip()
        with self._lock:
            store = self._read_store()
            ticket = store.get("tickets", {}).get(ticket_id)
            if ticket is None:
                return None
            current_status = ticket.get("status", "")
            if new_status not in _ALLOWED_STATUS_TRANSITIONS.get(current_status, set()):
                raise InvalidStatusTransition(
                    f"Cannot transition ticket from {current_status} to {new_status}."
                )
            history = ticket.setdefault("status_history", [])
            history.append(
                {
                    "previous_status": current_status,
                    "new_status": new_status,
                    "changed_at": now_iso,
                    "reason": clean_reason,
                    "after_image_url": ticket.get("after_image_url"),
                }
            )
            ticket["status"] = new_status
            ticket["updated_at"] = now_iso
            if new_status == "RESOLVED":
                ticket["resolved_at"] = ticket.get("resolved_at") or now_iso
            elif current_status == "RESOLVED" and new_status == "UNDER_REVIEW":
                ticket["resolved_at"] = None
                ticket["after_image_url"] = None
                ticket["after_photo_file"] = None
                ticket["verification_verdict"] = None
                ticket["verification_confidence"] = None
                ticket["verification_summary"] = None
            self._write_store(store)
            return _public_ticket(ticket)

    def get_photo(self, ticket_id: str) -> Optional[tuple[bytes, str]]:
        with self._lock:
            store = self._read_store()
            ticket = store.get("tickets", {}).get(ticket_id)
        if not ticket:
            return None
        photo_file = ticket.get("photo_file")
        if not photo_file:
            return None
        path = (self.uploads_dir / photo_file).resolve()
        if not path.is_relative_to(self.uploads_dir.resolve()) or not path.exists():
            return None
        ext = path.suffix.lower().lstrip(".")
        return path.read_bytes(), _mime_from_ext(ext)

    def save_resolution_verification(
        self,
        ticket_id: str,
        after_bytes: bytes,
        ext: str,
        verdict: str,
        confidence: float,
        summary: str,
    ) -> Optional[dict[str, Any]]:
        now_iso = _utc_now().isoformat()
        with self._lock:
            store = self._read_store()
            ticket = store.get("tickets", {}).get(ticket_id)
            if ticket is None:
                return None
            after_filename = f"{ticket_id}_after_{uuid.uuid4().hex[:8]}.{ext}"
            (self.uploads_dir / after_filename).write_bytes(after_bytes)
            ticket["after_photo_file"] = after_filename
            ticket["after_image_url"] = f"/complaints/{ticket_id}/after-photo?file={after_filename}"
            ticket["verification_verdict"] = verdict
            ticket["verification_confidence"] = round(float(confidence), 4)
            ticket["verification_summary"] = summary.strip()
            ticket["updated_at"] = now_iso
            self._write_store(store)
            return _public_ticket(ticket)

    def get_after_photo(
        self, ticket_id: str, file_name: Optional[str] = None
    ) -> Optional[tuple[bytes, str]]:
        with self._lock:
            store = self._read_store()
            ticket = store.get("tickets", {}).get(ticket_id)
        if not ticket:
            return None
        if file_name:
            safe_name = Path(file_name).name
            if not safe_name.startswith(f"{ticket_id}_after"):
                return None
            target_file = safe_name
        else:
            target_file = ticket.get("after_photo_file")
        if not target_file:
            return None
        path = (self.uploads_dir / target_file).resolve()
        if not path.is_relative_to(self.uploads_dir.resolve()) or not path.exists():
            return None
        return path.read_bytes(), _mime_from_ext(path.suffix)


class FirestoreStorage(StorageBackend):
    """Google Cloud Firestore + Google Cloud Storage backend (for production deployment)."""

    def __init__(self, project_id: Optional[str] = None, bucket_name: Optional[str] = None) -> None:
        try:
            from google.cloud import firestore  # type: ignore
            from google.cloud import storage as gcs_storage  # type: ignore
        except ImportError as exc:
            raise RuntimeError(
                "google-cloud-firestore and google-cloud-storage are required when STORAGE_BACKEND=firestore"
            ) from exc
        resolved_bucket = (bucket_name or os.getenv("GCS_BUCKET_NAME", "")).strip()
        if not resolved_bucket:
            raise RuntimeError(
                "GCS_BUCKET_NAME must be configured when STORAGE_BACKEND=firestore."
            )
        resolved_project = project_id or os.getenv("GCP_PROJECT_ID") or os.getenv("GOOGLE_CLOUD_PROJECT")
        self._firestore = firestore
        self._db = firestore.Client(project=resolved_project)
        self._gcs = gcs_storage.Client(project=resolved_project)
        self._bucket = self._gcs.bucket(resolved_bucket)
        self._ensure_seeded()

    def _ensure_seeded(self) -> None:
        expected_seeds = get_seed_tickets()
        expected_ids = {seed["ticket_id"] for seed in expected_seeds}
        existing_snaps = list(self._db.collection("tickets").where("is_sample", "==", True).stream())
        existing_ids = {s.id for s in existing_snaps}
        if existing_ids != expected_ids:
            for snap in existing_snaps:
                snap.reference.delete()
            for seed in expected_seeds:
                self._db.collection("tickets").document(seed["ticket_id"]).set(seed)

    def create_session(
        self,
        analysis: dict[str, Any],
        photo_bytes: bytes,
        mime_type: str,
        ext: str,
        citizen_text: Optional[str],
    ) -> str:
        session_id = uuid.uuid4().hex
        now = _utc_now()
        gcs_object = f"sessions/{session_id}.{ext}"
        self._bucket.blob(gcs_object).upload_from_string(photo_bytes, content_type=mime_type)
        self._db.collection("sessions").document(session_id).set(
            {
                "session_id": session_id,
                "analysis": analysis,
                "gcs_object": gcs_object,
                "mime_type": mime_type,
                "ext": ext,
                "citizen_text": citizen_text,
                "created_at": now.isoformat(),
                "expires_at": (now + timedelta(seconds=SESSION_TTL_SECONDS)).isoformat(),
                "used": False,
            }
        )
        return session_id

    def consume_session(self, session_id: str) -> dict[str, Any]:
        doc_ref = self._db.collection("sessions").document(session_id)
        transaction = self._db.transaction()

        @self._firestore.transactional
        def _consume_in_txn(txn: Any) -> dict[str, Any]:
            snap = doc_ref.get(transaction=txn)
            if not snap.exists:
                raise SessionNotFoundError("Analysis session not found.")
            session = snap.to_dict() or {}
            if session.get("used"):
                raise SessionAlreadyUsedError("Analysis session already used.")
            if _utc_now() > _parse_iso(session["expires_at"]):
                raise SessionExpiredError("Analysis session expired.")
            txn.update(doc_ref, {"used": True})
            session["used"] = True
            return session

        session = _consume_in_txn(transaction)
        gcs_object = session.get("gcs_object")
        if gcs_object:
            photo_bytes = self._bucket.blob(gcs_object).download_as_bytes()
            session["photo_b64"] = base64.b64encode(photo_bytes).decode("ascii")
        return session

    def release_session(self, session_id: str) -> None:
        doc_ref = self._db.collection("sessions").document(session_id)
        if doc_ref.get().exists:
            doc_ref.update({"used": False})

    def find_duplicates(
        self,
        category: str,
        lat: float,
        lng: float,
        now: Optional[datetime] = None,
        location_label: Optional[str] = None,
    ) -> list[dict[str, Any]]:
        norm_cat = _normalize_category(category)
        snaps = self._db.collection("tickets").where("category", "==", norm_cat).stream()
        tickets = [s.to_dict() or {} for s in snaps]
        return _match_duplicate_records(
            tickets, norm_cat, lat, lng, now=now, location_label=location_label
        )

    def create_ticket(self, ticket_data: dict[str, Any], photo_bytes: bytes, ext: str) -> dict[str, Any]:
        ticket_id = f"CS-2026-{uuid.uuid4().hex[:6].upper()}"
        gcs_object = f"tickets/{ticket_id}.{ext}"
        blob = self._bucket.blob(gcs_object)
        blob.upload_from_string(photo_bytes, content_type=_mime_from_ext(ext))
        record = {
            **ticket_data,
            "ticket_id": ticket_id,
            "photo_url": f"/complaints/{ticket_id}/photo",
            "gcs_object": gcs_object,
        }
        try:
            self._db.collection("tickets").document(ticket_id).set(record)
        except Exception:
            try:
                blob.delete()
            except Exception:
                pass
            raise
        return _public_ticket(record)

    def get_ticket(self, ticket_id: str) -> Optional[dict[str, Any]]:
        snap = self._db.collection("tickets").document(ticket_id).get()
        return _public_ticket(snap.to_dict() or {}) if snap.exists else None

    def list_tickets(
        self,
        limit: int = 20,
        offset: int = 0,
        status: Optional[str] = None,
        category: Optional[str] = None,
        ward: Optional[str] = None,
        is_sample: Optional[bool] = None,
    ) -> tuple[list[dict[str, Any]], int]:
        items = [_public_ticket(s.to_dict() or {}) for s in self._db.collection("tickets").stream()]
        filtered = [
            t
            for t in items
            if t
            and (status is None or t.get("status") == status)
            and (category is None or t.get("category") == category)
            and (ward is None or t.get("ward", "").lower() == ward.lower())
            and (is_sample is None or bool(t.get("is_sample")) == is_sample)
        ]
        filtered.sort(key=lambda x: x["created_at"], reverse=True)
        return filtered[offset : offset + limit], len(filtered)

    def update_ticket_status(
        self, ticket_id: str, new_status: str, reason: str = ""
    ) -> Optional[dict[str, Any]]:
        doc_ref = self._db.collection("tickets").document(ticket_id)
        snap = doc_ref.get()
        if not snap.exists:
            return None
        now_iso = _utc_now().isoformat()
        clean_reason = (reason or "").strip()
        ticket = snap.to_dict() or {}
        current_status = ticket.get("status", "")
        if new_status not in _ALLOWED_STATUS_TRANSITIONS.get(current_status, set()):
            raise InvalidStatusTransition(
                f"Cannot transition ticket from {current_status} to {new_status}."
            )
        history = list(ticket.get("status_history") or [])
        history.append(
            {
                "previous_status": current_status,
                "new_status": new_status,
                "changed_at": now_iso,
                "reason": clean_reason,
                "after_image_url": ticket.get("after_image_url"),
            }
        )
        updates: dict[str, Any] = {
            "status": new_status,
            "updated_at": now_iso,
            "status_history": history,
        }
        if new_status == "RESOLVED":
            updates["resolved_at"] = ticket.get("resolved_at") or now_iso
        elif current_status == "RESOLVED" and new_status == "UNDER_REVIEW":
            updates["resolved_at"] = None
            updates["after_image_url"] = None
            updates["after_gcs_object"] = None
            updates["verification_verdict"] = None
            updates["verification_confidence"] = None
            updates["verification_summary"] = None
        doc_ref.update(updates)
        ticket.update(updates)
        return _public_ticket(ticket)

    def get_photo(self, ticket_id: str) -> Optional[tuple[bytes, str]]:
        snap = self._db.collection("tickets").document(ticket_id).get()
        if not snap.exists:
            return None
        ticket = snap.to_dict() or {}
        gcs_object = ticket.get("gcs_object")
        if not gcs_object:
            return None
        ext = Path(gcs_object).suffix.lstrip(".") or "jpg"
        return self._bucket.blob(gcs_object).download_as_bytes(), _mime_from_ext(ext)

    def save_resolution_verification(
        self,
        ticket_id: str,
        after_bytes: bytes,
        ext: str,
        verdict: str,
        confidence: float,
        summary: str,
    ) -> Optional[dict[str, Any]]:
        doc_ref = self._db.collection("tickets").document(ticket_id)
        snap = doc_ref.get()
        if not snap.exists:
            return None
        now_iso = _utc_now().isoformat()
        ticket = snap.to_dict() or {}
        after_name = f"{ticket_id}_after_{uuid.uuid4().hex[:8]}.{ext}"
        after_gcs_object = f"tickets/{after_name}"
        self._bucket.blob(after_gcs_object).upload_from_string(
            after_bytes, content_type=_mime_from_ext(ext)
        )
        updates: dict[str, Any] = {
            "after_image_url": f"/complaints/{ticket_id}/after-photo?file={after_name}",
            "after_gcs_object": after_gcs_object,
            "verification_verdict": verdict,
            "verification_confidence": round(float(confidence), 4),
            "verification_summary": summary.strip(),
            "updated_at": now_iso,
        }
        doc_ref.update(updates)
        ticket.update(updates)
        return _public_ticket(ticket)

    def get_after_photo(
        self, ticket_id: str, file_name: Optional[str] = None
    ) -> Optional[tuple[bytes, str]]:
        snap = self._db.collection("tickets").document(ticket_id).get()
        if not snap.exists:
            return None
        ticket = snap.to_dict() or {}
        if file_name:
            safe_name = Path(file_name).name
            if not safe_name.startswith(f"{ticket_id}_after"):
                return None
            after_gcs_object = f"tickets/{safe_name}"
        else:
            after_gcs_object = ticket.get("after_gcs_object")
        if not after_gcs_object:
            return None
        ext = Path(after_gcs_object).suffix.lstrip(".") or "jpg"
        return self._bucket.blob(after_gcs_object).download_as_bytes(), _mime_from_ext(ext)


def get_storage() -> StorageBackend:
    backend = os.getenv("STORAGE_BACKEND", "local").strip().lower()
    if backend == "firestore":
        return FirestoreStorage()
    return LocalStorage()
