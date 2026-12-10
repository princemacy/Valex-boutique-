import json
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

import psycopg

DSN = {
    "host": os.environ["PGHOST"],
    "port": os.environ["PGPORT"],
    "dbname": os.environ["PGDATABASE"],
    "user": os.environ["PGUSER"],
    "password": os.environ["PGPASSWORD"],
}
USER = "00000000-0000-4000-8000-000000000001"
MEMBER_2 = "00000000-0000-4000-8000-000000000002"
SELLER_OWNER = "00000000-0000-4000-8000-000000000003"
SELLER_MEMBER = "00000000-0000-4000-8000-000000000004"
VISUAL_SUB = "10000000-0000-4000-8000-000000000001"
VOICE_SUB = "10000000-0000-4000-8000-000000000002"
TODAY = date(2026, 12, 9)


def rpc(name, *args):
    signatures = {
        "svc_ai_usage_reserve": "select public.svc_ai_usage_reserve(%s::uuid, %s::text, %s::integer, %s::date, %s::boolean)",
        "svc_ai_usage_release": "select public.svc_ai_usage_release(%s::uuid, %s::text, %s::date)",
        "svc_pro_quota_consume": "select public.svc_pro_quota_consume(%s::uuid, %s::text, %s::integer)",
    }
    with psycopg.connect(**DSN) as conn:
        row = conn.execute(signatures[name], args).fetchone()
        result = row[0]
        if isinstance(result, str):
            result = json.loads(result)
        return result


def reserve_daily(_):
    return rpc("svc_ai_usage_reserve", USER, "concurrent_test", 5, TODAY, False)


with ThreadPoolExecutor(max_workers=20) as pool:
    results = list(pool.map(reserve_daily, range(20)))

allowed = sum(1 for item in results if item.get("ok") is True)
denied = sum(1 for item in results if item.get("code") == "limit_reached")
assert allowed == 5, f"expected exactly 5 accepted reservations, got {allowed}"
assert denied == 15, f"expected 15 limit rejections, got {denied}"

with psycopg.connect(**DSN) as conn:
    total = conn.execute(
        "select coalesce(sum(n), 0) from public.ai_usage where user_id=%s and task='concurrent_test'",
        (USER,),
    ).fetchone()[0]
assert total == 5, f"counter should equal 5, got {total}"

# Lifetime limits span calendar days and share the same lock.
day2 = TODAY + timedelta(days=1)
day3 = TODAY + timedelta(days=2)
first = rpc("svc_ai_usage_reserve", USER, "lifetime_test", 2, TODAY, True)
second = rpc("svc_ai_usage_reserve", USER, "lifetime_test", 2, day2, True)
third = rpc("svc_ai_usage_reserve", USER, "lifetime_test", 2, day3, True)
assert first.get("ok") and second.get("ok"), "first two lifetime reservations should pass"
assert third.get("code") == "limit_reached", "third lifetime reservation should be rejected"

released = rpc("svc_ai_usage_release", USER, "lifetime_test", day2)
assert released.get("ok") is True, "provider-failure release should decrement the reservation"
fourth = rpc("svc_ai_usage_reserve", USER, "lifetime_test", 2, day3, True)
assert fourth.get("ok") is True, "released lifetime reservation should free one slot"

# Create disposable Pro fixtures. Shared members must consume one shared daily cap.
with psycopg.connect(**DSN) as conn:
    conn.execute(
        "insert into public.pro_plans(code, side, days, quota_visual, quota_voice_min) values "
        "('buyer_shared', 'buyer', 30, 60, 0), "
        "('seller_personal', 'seller', 30, 0, 60)"
    )
    conn.execute(
        "insert into public.pro_subscriptions(id, owner_id, plan_code, side, status, expires_at) values "
        "(%s, %s, 'buyer_shared', 'buyer', 'active', now() + interval '30 days'), "
        "(%s, %s, 'seller_personal', 'seller', 'active', now() + interval '30 days')",
        (VISUAL_SUB, USER, VOICE_SUB, SELLER_OWNER),
    )
    conn.execute(
        "insert into public.pro_members(subscription_id, user_id, status) values "
        "(%s, %s, 'active'), (%s, %s, 'active'), (%s, %s, 'active')",
        (VISUAL_SUB, USER, VISUAL_SUB, MEMBER_2, VOICE_SUB, SELLER_MEMBER),
    )
    conn.execute(
        "insert into public.pro_quotas(subscription_id, metric, allowance, used) values "
        "(%s, 'visual', 60, 0), (%s, 'voice_min', 60, 0)",
        (VISUAL_SUB, VOICE_SUB),
    )

# Current daily limits are derived from monthly allowances / 30 plan days:
# 60 visual/month => 2/day; 60 voice minutes/month => 2 minutes/day.
def consume_shared_visual(i):
    member = USER if i % 2 == 0 else MEMBER_2
    return rpc("svc_pro_quota_consume", member, "visual", 1)


with ThreadPoolExecutor(max_workers=20) as pool:
    visual_results = list(pool.map(consume_shared_visual, range(20)))

visual_allowed = sum(1 for item in visual_results if item.get("ok") is True)
visual_daily_denied = sum(1 for item in visual_results if item.get("error") == "daily_limit_reached")
assert visual_allowed == 2, f"shared visual daily cap should allow 2 total, got {visual_allowed}"
assert visual_daily_denied == 18, f"shared visual daily cap should reject 18, got {visual_daily_denied}"

with psycopg.connect(**DSN) as conn:
    visual_monthly_used = conn.execute(
        "select used from public.pro_quotas where subscription_id=%s and metric='visual'",
        (VISUAL_SUB,),
    ).fetchone()[0]
    visual_daily_used = conn.execute(
        "select n from public.ai_usage where user_id=%s and task=%s",
        (USER, f"pro_visual:{VISUAL_SUB}"),
    ).fetchone()[0]
assert visual_monthly_used == 2, f"monthly visual counter should be 2, got {visual_monthly_used}"
assert visual_daily_used == 2, f"shared daily visual counter should be 2, got {visual_daily_used}"


def consume_voice(_):
    return rpc("svc_pro_quota_consume", SELLER_MEMBER, "voice_min", 1)


with ThreadPoolExecutor(max_workers=10) as pool:
    voice_results = list(pool.map(consume_voice, range(10)))

voice_allowed = sum(1 for item in voice_results if item.get("ok") is True)
voice_daily_denied = sum(1 for item in voice_results if item.get("error") == "daily_limit_reached")
assert voice_allowed == 2, f"seller voice daily cap should allow 2 minutes, got {voice_allowed}"
assert voice_daily_denied == 8, f"seller voice daily cap should reject 8, got {voice_daily_denied}"

with psycopg.connect(**DSN) as conn:
    voice_monthly_used = conn.execute(
        "select used from public.pro_quotas where subscription_id=%s and metric='voice_min'",
        (VOICE_SUB,),
    ).fetchone()[0]
    voice_daily_used = conn.execute(
        "select n from public.ai_usage where user_id=%s and task=%s",
        (SELLER_OWNER, f"pro_voice_min:{VOICE_SUB}"),
    ).fetchone()[0]
assert voice_monthly_used == 2, f"monthly voice counter should be 2, got {voice_monthly_used}"
assert voice_daily_used == 2, f"daily voice counter should be 2, got {voice_daily_used}"

invalid_metric = rpc("svc_pro_quota_consume", USER, "chat", 1)
assert invalid_metric.get("error") == "invalid_quota_request", "chat must remain on monthly credit wallet"

# Verify privileged quota RPCs are unavailable to browser roles.
with psycopg.connect(**DSN) as conn:
    acl = conn.execute("""
      select
        has_function_privilege('anon', 'public.svc_ai_usage_reserve(uuid,text,integer,date,boolean)', 'EXECUTE'),
        has_function_privilege('authenticated', 'public.svc_ai_usage_reserve(uuid,text,integer,date,boolean)', 'EXECUTE'),
        has_function_privilege('service_role', 'public.svc_ai_usage_reserve(uuid,text,integer,date,boolean)', 'EXECUTE'),
        has_function_privilege('anon', 'public.svc_pro_quota_consume(uuid,text,integer)', 'EXECUTE'),
        has_function_privilege('authenticated', 'public.svc_pro_quota_consume(uuid,text,integer)', 'EXECUTE'),
        has_function_privilege('service_role', 'public.svc_pro_quota_consume(uuid,text,integer)', 'EXECUTE')
    """).fetchone()
assert acl == (False, False, True, False, False, True), f"unexpected function grants: {acl}"

print("PASS: atomic free/lifetime quotas, shared Pro daily visual cap, seller voice-minute cap, and service-role-only grants")
