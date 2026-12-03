"""
2FA pending token (tl-f003).

The password step of a 2FA login returns a `type: "2fa_pending"` JWT. Only
POST /v1/auth/2fa/verify accepts it; every get_current_user route rejects it.

Route-rejection tests use the `totp_token` from the real POST /v1/auth/login,
never a hand-built token, so they test what a password-only attacker holds.
"""
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import pyotp
import pytest
from httpx import AsyncClient
from jose import jwt

from core.config import Settings, settings
from core.security import create_2fa_pending_token, create_access_token, decode_access_token
from models.company import Company
from tests.conftest import register

PASSWORD = "password123"
PENDING_DETAIL = "Invalid or expired 2FA token"


@dataclass
class TwoFAUser:
    email: str
    user_id: str
    company_id: str
    secret: str
    backup_codes: list[str]


@pytest.fixture(autouse=True)
def _no_2fa_email():
    """Never send real mail from these tests (config may load a .env from the cwd)."""
    with (
        patch("api.v1.auth.send_2fa_enabled_email"),
        patch("api.v1.auth.send_2fa_disabled_email"),
    ):
        yield


def _bearer(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


async def _make_2fa_user(client: AsyncClient, email: str, account_type: str = "company") -> TwoFAUser:
    """Register, then turn 2FA on through the real /2fa/setup and /2fa/enable routes."""
    if account_type == "company":
        tokens = await register(client, email, password=PASSWORD)
    else:
        res = await client.post(
            "/v1/auth/register",
            json={"email": email, "password": PASSWORD, "company_name": "Partner Co", "account_type": account_type},
        )
        assert res.status_code == 201, res.text
        tokens = res.json()
    headers = _bearer(tokens["access_token"])

    me = await client.get("/v1/auth/me", headers=headers)
    assert me.status_code == 200, me.text

    setup = await client.post("/v1/auth/2fa/setup", headers=headers)
    assert setup.status_code == 200, setup.text
    secret = setup.json()["secret"]

    enable = await client.post("/v1/auth/2fa/enable", headers=headers, json={"code": pyotp.TOTP(secret).now()})
    assert enable.status_code == 204, enable.text

    return TwoFAUser(
        email=email,
        user_id=me.json()["id"],
        company_id=me.json()["company_id"],
        secret=secret,
        backup_codes=setup.json()["backup_codes"],
    )


@pytest.fixture
async def twofa_user(client: AsyncClient) -> TwoFAUser:
    return await _make_2fa_user(client, "twofa@example.com")


async def _login(client: AsyncClient, email: str) -> dict:
    res = await client.post("/v1/auth/login", json={"email": email, "password": PASSWORD})
    assert res.status_code == 200, res.text
    return res.json()


async def _login_2fa(client: AsyncClient, email: str) -> str:
    """Password step for a 2FA user; returns the totp_token exactly as the API hands it out."""
    data = await _login(client, email)
    assert data["requires_2fa"] is True
    return data["totp_token"]


async def _verify(client: AsyncClient, totp_token: str, code: str):
    return await client.post("/v1/auth/2fa/verify", json={"totp_token": totp_token, "code": code})


# ── Fails on main ───────────────────────────────────────────────────────────


def test_pending_expiry_setting_defaults_to_5_minutes():
    assert Settings.model_fields["jwt_2fa_pending_expire_minutes"].default == 5


async def test_login_with_2fa_returns_pending_token_only(client: AsyncClient, twofa_user: TwoFAUser):
    data = await _login(client, twofa_user.email)

    assert data["requires_2fa"] is True
    assert data["access_token"] == ""
    assert data["refresh_token"] == ""

    claims = decode_access_token(data["totp_token"])
    assert claims["type"] == "2fa_pending"
    assert claims["sub"] == twofa_user.user_id
    assert "company_id" not in claims
    assert claims["exp"] - claims["iat"] == settings.jwt_2fa_pending_expire_minutes * 60


async def test_pending_token_rejected_on_me(client: AsyncClient, twofa_user: TwoFAUser):
    pending = await _login_2fa(client, twofa_user.email)

    res = await client.get("/v1/auth/me", headers=_bearer(pending))
    assert res.status_code == 401
    assert res.json()["detail"] == "Invalid token"


async def test_pending_token_cannot_disable_2fa(client: AsyncClient, twofa_user: TwoFAUser):
    pending = await _login_2fa(client, twofa_user.email)

    res = await client.post("/v1/auth/2fa/disable", headers=_bearer(pending), json={"password": PASSWORD})
    assert res.status_code == 401

    # 2FA is still on: a fresh login still stops at the code step.
    assert (await _login(client, twofa_user.email))["requires_2fa"] is True


async def test_pending_token_cannot_reset_2fa_secret(client: AsyncClient, twofa_user: TwoFAUser):
    pending = await _login_2fa(client, twofa_user.email)

    res = await client.post("/v1/auth/2fa/setup", headers=_bearer(pending))
    assert res.status_code == 401

    # The stored secret is unchanged: a code from the original secret still verifies.
    fresh = await _login_2fa(client, twofa_user.email)
    ok = await _verify(client, fresh, pyotp.TOTP(twofa_user.secret).now())
    assert ok.status_code == 200, ok.text


async def test_pending_token_cannot_regenerate_backup_codes(client: AsyncClient, twofa_user: TwoFAUser):
    pending = await _login_2fa(client, twofa_user.email)

    res = await client.post("/v1/auth/2fa/backup-codes", headers=_bearer(pending), json={"password": PASSWORD})
    assert res.status_code == 401

    # The original backup codes still work.
    fresh = await _login_2fa(client, twofa_user.email)
    ok = await _verify(client, fresh, twofa_user.backup_codes[0])
    assert ok.status_code == 200, ok.text


async def test_pending_token_rejected_on_admin_route(client: AsyncClient, twofa_user: TwoFAUser):
    pending = await _login_2fa(client, twofa_user.email)

    res = await client.get("/v1/org/invites", headers=_bearer(pending))
    assert res.status_code == 401


async def test_pending_token_rejected_on_partner_route(client: AsyncClient):
    partner = await _make_2fa_user(client, "twofa-partner@example.com", account_type="partner")
    pending = await _login_2fa(client, partner.email)

    res = await client.get("/v1/partner/clients", headers=_bearer(pending))
    assert res.status_code == 401


async def test_verify_rejects_access_token(client: AsyncClient, twofa_user: TwoFAUser):
    access = create_access_token(twofa_user.user_id, twofa_user.company_id)

    res = await _verify(client, access, pyotp.TOTP(twofa_user.secret).now())
    assert res.status_code == 401
    assert res.json()["detail"] == PENDING_DETAIL


async def test_verify_rejects_token_without_type(client: AsyncClient, twofa_user: TwoFAUser):
    untyped = jwt.encode(
        {"sub": twofa_user.user_id, "exp": datetime.now(timezone.utc) + timedelta(minutes=5)},
        settings.secret_key,
        algorithm="HS256",
    )

    res = await _verify(client, untyped, pyotp.TOTP(twofa_user.secret).now())
    assert res.status_code == 401
    assert res.json()["detail"] == PENDING_DETAIL


async def test_verify_with_totp_logs_in(client: AsyncClient, twofa_user: TwoFAUser):
    pending = await _login_2fa(client, twofa_user.email)
    assert decode_access_token(pending)["type"] == "2fa_pending"

    res = await _verify(client, pending, pyotp.TOTP(twofa_user.secret).now())
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["access_token"] and data["refresh_token"]

    me = await client.get("/v1/auth/me", headers=_bearer(data["access_token"]))
    assert me.status_code == 200
    assert me.json()["id"] == twofa_user.user_id
    assert me.json()["company_id"] == twofa_user.company_id


async def test_verify_with_backup_code_logs_in(client: AsyncClient, twofa_user: TwoFAUser):
    pending = await _login_2fa(client, twofa_user.email)
    assert decode_access_token(pending)["type"] == "2fa_pending"

    res = await _verify(client, pending, twofa_user.backup_codes[0])
    assert res.status_code == 200, res.text

    me = await client.get("/v1/auth/me", headers=_bearer(res.json()["access_token"]))
    assert me.status_code == 200
    assert me.json()["id"] == twofa_user.user_id


# ── Regression guards (pass before and after) ───────────────────────────────


async def test_verify_rejects_wrong_key_token(client: AsyncClient, twofa_user: TwoFAUser):
    forged = jwt.encode(
        {
            "sub": twofa_user.user_id,
            "type": "2fa_pending",
            "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
        },
        "not-the-real-secret-key",
        algorithm="HS256",
    )

    res = await _verify(client, forged, pyotp.TOTP(twofa_user.secret).now())
    assert res.status_code == 401
    assert res.json()["detail"] == PENDING_DETAIL


async def test_verify_rejects_expired_pending_token(client: AsyncClient, twofa_user: TwoFAUser):
    expired = create_2fa_pending_token(twofa_user.user_id, expire_minutes=-1)

    res = await _verify(client, expired, pyotp.TOTP(twofa_user.secret).now())
    assert res.status_code == 401
    assert res.json()["detail"] == PENDING_DETAIL


async def test_backup_code_cannot_be_reused(client: AsyncClient, twofa_user: TwoFAUser):
    code = twofa_user.backup_codes[0]

    first = await _verify(client, await _login_2fa(client, twofa_user.email), code)
    assert first.status_code == 200, first.text

    second = await _verify(client, await _login_2fa(client, twofa_user.email), code)
    assert second.status_code == 401
    assert second.json()["detail"] == "Invalid authentication code"


async def test_login_without_2fa_returns_working_tokens(client: AsyncClient):
    await register(client, "plain@example.com", password=PASSWORD)

    data = await _login(client, "plain@example.com")
    assert not data.get("requires_2fa")
    assert data["access_token"] and data["refresh_token"]

    me = await client.get("/v1/auth/me", headers=_bearer(data["access_token"]))
    assert me.status_code == 200


async def test_refreshed_access_token_still_works(client: AsyncClient):
    tokens = await register(client, "refresh2fa@example.com", password=PASSWORD)

    res = await client.post("/v1/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    assert res.status_code == 200, res.text

    me = await client.get("/v1/auth/me", headers=_bearer(res.json()["access_token"]))
    assert me.status_code == 200


async def test_partner_switch_token_still_works(client: AsyncClient, db):
    res = await client.post(
        "/v1/auth/register",
        json={"email": "switch@example.com", "password": PASSWORD, "company_name": "Partner Co", "account_type": "partner"},
    )
    assert res.status_code == 201, res.text
    partner_headers = _bearer(res.json()["access_token"])
    partner_company_id = (await client.get("/v1/auth/me", headers=partner_headers)).json()["company_id"]

    client_company = Company(
        name="Client Co",
        plan="growth",
        partner_id=uuid.UUID(partner_company_id),
        onboarding_completed=True,
    )
    db.add(client_company)
    await db.flush()

    switch = await client.get(f"/v1/partner/clients/{client_company.id}/switch", headers=partner_headers)
    assert switch.status_code == 200, switch.text

    me = await client.get("/v1/auth/me", headers=_bearer(switch.json()["access_token"]))
    assert me.status_code == 200
    assert me.json()["company_id"] == str(client_company.id)
