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
TODAY = date(2026, 12, 9)

def rpc(name, *args):
    signatures = {
        "svc_ai_usage_reserve": "select public.svc_ai_usage_reserve(%s::uuid, %s::text, %s::integer, %s::date, %s::boolean)",
        "svc_ai_usage_release": "select public.svc_ai_usage_release(%s::uuid, %s::text, %s::date)",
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

# Verify the privileged RPCs are unavailable to browser roles.
with psycopg.connect(**DSN) as conn:
    acl = conn.execute("""
      select
        has_function_privilege('anon', 'public.svc_ai_usage_reserve(uuid,text,integer,date,boolean)', 'EXECUTE'),
        has_function_privilege('authenticated', 'public.svc_ai_usage_reserve(uuid,text,integer,date,boolean)', 'EXECUTE'),
        has_function_privilege('service_role', 'public.svc_ai_usage_reserve(uuid,text,integer,date,boolean)', 'EXECUTE')
    """).fetchone()
assert acl == (False, False, True), f"unexpected function grants: {acl}"

print("PASS: concurrent daily cap, lifetime cap, release, and service-role-only grants")
