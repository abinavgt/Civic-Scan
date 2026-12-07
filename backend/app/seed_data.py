from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.gemini_service import DEPARTMENTS
from app.schemas import Category, Language, ReviewStatus, Severity, TicketStatus

_BASE_TIME = datetime(2026, 11, 20, 9, 0, 0, tzinfo=timezone.utc)


def _ts(hours_offset: int) -> str:
    return (_BASE_TIME + timedelta(hours=hours_offset)).isoformat()


def get_seed_tickets() -> list[dict]:
    """Return 15 realistic India sample tickets across 15 cities/wards (8 UNDER_REVIEW, 7 RESOLVED, is_sample=True)."""
    raw_items = [
        # 1. Mumbai (RESOLVED)
        ("CS-2026-S00001", Category.POTHOLE, Severity.HIGH, "Andheri West, Mumbai", 19.1364, 72.8296,
         "Link Road near DN Nagar Metro, Andheri West, Mumbai", TicketStatus.RESOLVED, 2, 26,
         "Deep cracked road pothole slowing peak-hour traffic near metro junction.", Language.EN, 0.94),
        # 2. New Delhi (UNDER_REVIEW)
        ("CS-2026-S00002", Category.GARBAGE, Severity.MEDIUM, "Karol Bagh, New Delhi", 28.6519, 77.1909,
         "Ajmal Khan Road Market Lane, Karol Bagh, New Delhi", TicketStatus.UNDER_REVIEW, 14, None,
         "Overflowing garbage pile and waste dump beside commercial street corner.", Language.HI, 0.88),
        # 3. Bengaluru (UNDER_REVIEW)
        ("CS-2026-S00003", Category.STREETLIGHT, Severity.MEDIUM, "Indiranagar, Bengaluru", 12.9719, 77.6412,
         "80 Feet Road near Indiranagar Metro, Bengaluru", TicketStatus.UNDER_REVIEW, 20, None,
         "Tilted electric pole and two dark streetlights along pedestrian stretch.", Language.KN, 0.85),
        # 4. Chennai (RESOLVED)
        ("CS-2026-S00004", Category.DRAINAGE, Severity.HIGH, "T. Nagar, Chennai", 13.0418, 80.2341,
         "Usman Road Sub-way Approach, T. Nagar, Chennai", TicketStatus.RESOLVED, 4, 40,
         "Blocked stormwater drain causing heavy waterlogging near bus junction.", Language.TA, 0.91),
        # 5. Hyderabad (UNDER_REVIEW)
        ("CS-2026-S00005", Category.WATER_LEAK, Severity.HIGH, "Madhapur, Hyderabad", 17.4483, 78.3915,
         "Hitech City Main Road, Madhapur, Hyderabad", TicketStatus.UNDER_REVIEW, 22, None,
         "Burst municipal water pipeline flooding paved footpath and carriageway.", Language.EN, 0.93),
        # 6. Kolkata (UNDER_REVIEW)
        ("CS-2026-S00006", Category.DRAINAGE, Severity.HIGH, "Salt Lake, Kolkata", 22.5867, 88.4171,
         "Sector V Ring Road, Salt Lake, Kolkata", TicketStatus.UNDER_REVIEW, 28, None,
         "Overflowing roadside drain and sewage backup along service road.", Language.EN, 0.89),
        # 7. Pune (RESOLVED)
        ("CS-2026-S00007", Category.POTHOLE, Severity.MEDIUM, "Kothrud, Pune", 18.5074, 73.8077,
         "Paud Road near Karve Statue, Kothrud, Pune", TicketStatus.RESOLVED, 6, 36,
         "Cracked asphalt surface and sunken utility trench at signal crossing.", Language.HI, 0.90),
        # 8. Ahmedabad (UNDER_REVIEW)
        ("CS-2026-S00008", Category.GARBAGE, Severity.HIGH, "Navrangpura, Ahmedabad", 23.0365, 72.5611,
         "CG Road Municipal Crossing, Navrangpura, Ahmedabad", TicketStatus.UNDER_REVIEW, 34, None,
         "Unsegregated garbage and plastic pollution piled near stormwater grate.", Language.HI, 0.87),
        # 9. Jaipur (UNDER_REVIEW)
        ("CS-2026-S00009", Category.STREETLIGHT, Severity.HIGH, "Malviya Nagar, Jaipur", 26.8549, 75.8243,
         "JLN Marg Service Lane, Malviya Nagar, Jaipur", TicketStatus.UNDER_REVIEW, 42, None,
         "Damaged electric pole with exposed wiring tilting toward traffic lane.", Language.HI, 0.92),
        # 10. Lucknow (RESOLVED)
        ("CS-2026-S00010", Category.WATER_LEAK, Severity.MEDIUM, "Gomti Nagar, Lucknow", 26.8500, 80.9960,
         "Vibhuti Khand Main Road, Gomti Nagar, Lucknow", TicketStatus.RESOLVED, 8, 32,
         "Continuous water main valve leakage eroding roadside shoulder.", Language.HI, 0.89),
        # 11. Kochi (UNDER_REVIEW)
        ("CS-2026-S00011", Category.OTHER_CIVIC, Severity.HIGH, "Edappally, Kochi", 10.0261, 76.3125,
         "NH Bypass Junction, Edappally, Kochi", TicketStatus.UNDER_REVIEW, 48, None,
         "Fallen tree and snapped branches blocking pedestrian walkway after squall.", Language.EN, 0.94),
        # 12. Chandigarh (RESOLVED)
        ("CS-2026-S00012", Category.OTHER_CIVIC, Severity.MEDIUM, "Sector 17, Chandigarh", 30.7415, 76.7681,
         "Jan Marg Plaza Approach, Sector 17, Chandigarh", TicketStatus.RESOLVED, 10, 28,
         "Fallen tree limb and broken concrete curb slab obstructing cycle track.", Language.EN, 0.86),
        # 13. Bhopal (UNDER_REVIEW)
        ("CS-2026-S00013", Category.GARBAGE, Severity.MEDIUM, "Arera Colony, Bhopal", 23.2156, 77.4305,
         "E-4 Market Approach Road, Arera Colony, Bhopal", TicketStatus.UNDER_REVIEW, 56, None,
         "Smoke and burning waste pollution beside residential boundary wall.", Language.HI, 0.84),
        # 14. Surat (RESOLVED)
        ("CS-2026-S00014", Category.DRAINAGE, Severity.MEDIUM, "Adajan, Surat", 21.1959, 72.7933,
         "LP Savani Road, Adajan, Surat", TicketStatus.RESOLVED, 12, 34,
         "Silt-choked stormwater drain grate cleared before monsoon peak.", Language.HI, 0.88),
        # 15. Nagpur (RESOLVED)
        ("CS-2026-S00015", Category.POTHOLE, Severity.LOW, "Dharampeth, Nagpur", 21.1397, 79.0622,
         "WHC Road near Shankar Nagar Square, Dharampeth, Nagpur", TicketStatus.RESOLVED, 16, 44,
         "Cracked road edge and shallow pothole patched near school zone.", Language.EN, 0.91),
    ]

    tickets: list[dict] = []
    for (
        tid,
        cat,
        sev,
        ward,
        lat,
        lng,
        addr,
        status,
        created_h,
        resolved_h,
        summary,
        lang,
        conf,
    ) in raw_items:
        created_at = _ts(created_h)
        resolved_at = _ts(resolved_h) if resolved_h is not None else None
        updated_at = resolved_at or _ts(created_h + 2)
        tickets.append(
            {
                "ticket_id": tid,
                "category": cat.value,
                "severity": sev.value,
                "department": DEPARTMENTS[cat],
                "summary_en": summary,
                "detected_language": lang.value,
                "review_status": ReviewStatus.OK.value,
                "confidence": conf,
                "status": status.value,
                "ward": ward,
                "is_sample": True,
                "lat": lat,
                "lng": lng,
                "location_source": "seed",
                "readable_address": addr,
                "citizen_text": None,
                "photo_url": None,
                "duplicate_flag": False,
                "possible_duplicate_ids": [],
                "created_at": created_at,
                "updated_at": updated_at,
                "resolved_at": resolved_at,
            }
        )
    return tickets
