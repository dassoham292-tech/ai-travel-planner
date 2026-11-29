import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import urllib.parse
import urllib.request
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from google import genai
from google.genai import types
from pydantic import BaseModel, Field

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
DB_PATH = BASE_DIR / "travel_planner.db"
SESSION_SECRET = os.getenv("SESSION_SECRET", "dev-secret-change-in-production")
COOKIE_NAME = "tp_session"

app = FastAPI(title="AI Travel Planner")
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")



# ---------------------------------------------------------------------------
# Database
# ---------------------------------------------------------------------------
import psycopg2
from psycopg2.extras import RealDictCursor

DATABASE_URL = os.getenv("DATABASE_URL", "").strip()


class DBConnection:
    def __init__(self, conn):
        self.conn = conn

    def execute(self, sql, params=()):
        sql = sql.replace("?", "%s")
        with self.conn.cursor() as cur:
            cur.execute(sql, params)
            return cur

    def commit(self):
        self.conn.commit()

    def close(self):
        self.conn.close()


@contextmanager
def get_db():
    if not DATABASE_URL:
        raise RuntimeError("DATABASE_URL is not configured")

    raw_conn = psycopg2.connect(DATABASE_URL)
    raw_conn.cursor_factory = RealDictCursor
    conn = DBConnection(raw_conn)

    try:
        yield conn
    finally:
        conn.close()


def init_db():
    if not DATABASE_URL:
        print("DATABASE_URL is not configured. Database initialization skipped.")
        return

    with psycopg2.connect(DATABASE_URL) as conn:
        with conn.cursor() as cur:
            cur.execute("""
                CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    email TEXT UNIQUE NOT NULL,
                    password_hash TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )
            """)

            cur.execute("""
                CREATE TABLE IF NOT EXISTS trips (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    destination TEXT NOT NULL,
                    country TEXT,
                    image_url TEXT,
                    start_date TEXT,
                    duration INTEGER NOT NULL,
                    budget TEXT NOT NULL,
                    companions TEXT NOT NULL,
                    interests TEXT NOT NULL,
                    itinerary TEXT NOT NULL,
                    total_cost DOUBLE PRECISION,
                    is_public INTEGER NOT NULL DEFAULT 0,
                    share_token TEXT UNIQUE,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )
            """)

        conn.commit()


init_db()



@contextmanager
def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
    finally:
        conn.close()


init_db()


# ---------------------------------------------------------------------------
# Auth Helpers
# ---------------------------------------------------------------------------
def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.scrypt(password.encode(), salt=salt.encode(), n=16384, r=8, p=1)
    return f"{salt}:{dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        salt, expected = stored.split(":")
        dk = hashlib.scrypt(password.encode(), salt=salt.encode(), n=16384, r=8, p=1)
        return hmac.compare_digest(dk.hex(), expected)
    except Exception:
        return False


def sign_session(user_id: str) -> str:
    sig = hmac.new(SESSION_SECRET.encode(), user_id.encode(), hashlib.sha256).hexdigest()
    return f"{user_id}.{sig}"


def verify_session(token: Optional[str]) -> Optional[str]:
    if not token or "." not in token:
        return None
    user_id, sig = token.rsplit(".", 1)
    expected = hmac.new(SESSION_SECRET.encode(), user_id.encode(), hashlib.sha256).hexdigest()
    return user_id if hmac.compare_digest(sig, expected) else None


def get_current_user(request: Request) -> Optional[dict[str, Any]]:
    user_id = verify_session(request.cookies.get(COOKIE_NAME))
    if not user_id:
        return None
    with get_db() as conn:
        row = conn.execute(
            "SELECT id, name, email, created_at FROM users WHERE id = ?", (user_id,)
        ).fetchone()
        return dict(row) if row else None


def set_session_cookie(response: Response, user_id: str) -> None:
    response.set_cookie(
        key=COOKIE_NAME,
        value=sign_session(user_id),
        httponly=True,
        samesite="lax",
        max_age=60 * 60 * 24 * 14,
    )


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------
class RegisterReq(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    email: str = Field(min_length=4, max_length=120)
    password: str = Field(min_length=6, max_length=120)


class LoginReq(BaseModel):
    email: str
    password: str


class GenerateReq(BaseModel):
    destination: str = Field(min_length=2, max_length=120)
    country: Optional[str] = None
    startDate: Optional[str] = None
    duration: int = Field(ge=1, le=14)
    budget: Literal["Budget", "Moderate", "Luxury"]
    companions: Literal["Solo", "Couple", "Family", "Friends"]
    interests: list[str] = Field(min_length=1)


class SaveTripReq(BaseModel):
    destination: str
    country: Optional[str] = None
    imageUrl: Optional[str] = None
    startDate: Optional[str] = None
    duration: int
    budget: str
    companions: str
    interests: list[str]
    itinerary: dict[str, Any]
    totalCost: Optional[float] = None


class PatchTripReq(BaseModel):
    isPublic: bool


# ---------------------------------------------------------------------------
# Auth Routes
# ---------------------------------------------------------------------------
@app.get("/api/auth/me")
def auth_me(request: Request):
    user = get_current_user(request)
    return {"user": user}


@app.post("/api/auth/register")
def auth_register(data: RegisterReq):
    email = data.email.strip().lower()
    with get_db() as conn:
        existing = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        if existing:
            raise HTTPException(status_code=409, detail="An account with this email already exists")

        user_id = secrets.token_hex(12)
        now = datetime.now(timezone.utc).isoformat()
        conn.execute(
            "INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
            (user_id, data.name.strip(), email, hash_password(data.password), now),
        )
        conn.commit()

    resp = JSONResponse({"user": {"id": user_id, "name": data.name.strip(), "email": email}})
    set_session_cookie(resp, user_id)
    return resp


@app.post("/api/auth/login")
def auth_login(data: LoginReq):
    email = data.email.strip().lower()
    with get_db() as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if not row or not verify_password(data.password, row["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid email or password")

        user = {"id": row["id"], "name": row["name"], "email": row["email"]}

    resp = JSONResponse({"user": user})
    set_session_cookie(resp, row["id"])
    return resp


@app.post("/api/auth/logout")
def auth_logout():
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(COOKIE_NAME)
    return resp


# ---------------------------------------------------------------------------
# Places Search / Autocomplete
# ---------------------------------------------------------------------------
CURATED_PLACES = [
    {"city": "Paris", "country": "France"},
    {"city": "Tokyo", "country": "Japan"},
    {"city": "New York", "country": "USA"},
    {"city": "London", "country": "United Kingdom"},
    {"city": "Rome", "country": "Italy"},
    {"city": "Barcelona", "country": "Spain"},
    {"city": "Bali", "country": "Indonesia"},
    {"city": "Santorini", "country": "Greece"},
    {"city": "Kyoto", "country": "Japan"},
    {"city": "Amsterdam", "country": "Netherlands"},
    {"city": "Dubai", "country": "UAE"},
    {"city": "Bangkok", "country": "Thailand"},
    {"city": "Lisbon", "country": "Portugal"},
    {"city": "Singapore", "country": "Singapore"},
    {"city": "Istanbul", "country": "Turkey"},
    {"city": "Seoul", "country": "South Korea"},
    {"city": "Reykjavik", "country": "Iceland"},
    {"city": "Machu Picchu", "country": "Peru"},
]


@app.get("/api/places")
def search_places(q: str = ""):
    query = q.strip()
    if len(query) < 2:
        return {"places": CURATED_PLACES[:6]}

    # Try OpenStreetMap Nominatim for real global autocomplete
    try:
        url = (
            "https://nominatim.openstreetmap.org/search?"
            + urllib.parse.urlencode(
                {
                    "q": query,
                    "format": "json",
                    "addressdetails": 1,
                    "limit": 6,
                    "featuretype": "city",
                }
            )
        )
        req = urllib.request.Request(url, headers={"User-Agent": "AITravelPlanner/1.0"})
        with urllib.request.urlopen(req, timeout=3) as res:
            items = json.loads(res.read().decode("utf-8"))
            results = []
            seen = set()
            for item in items:
                addr = item.get("address", {})
                city = (
                    addr.get("city")
                    or addr.get("town")
                    or addr.get("village")
                    or item.get("name")
                    or ""
                )
                country = addr.get("country", "")
                key = f"{city.lower()}-{country.lower()}"
                if city and key not in seen:
                    seen.add(key)
                    results.append({"city": city, "country": country})
            if results:
                return {"places": results}
    except Exception:
        pass

    # Fast local fallback
    ql = query.lower()
    matches = [
        p
        for p in CURATED_PLACES
        if ql in p["city"].lower() or ql in p["country"].lower()
    ]
    return {"places": matches[:6]}


# ---------------------------------------------------------------------------
# AI Itinerary Generation
# ---------------------------------------------------------------------------
BUDGET_GUIDE = {
    "Budget": "budget-friendly options under $80/day, hostels, street food, free attractions",
    "Moderate": "mid-range options $120-250/day, 3-4 star hotels, local restaurants",
    "Luxury": "premium options $400+/day, 5-star hotels, fine dining, exclusive experiences",
}

COMPANION_GUIDE = {
    "Solo": "solo-friendly activities, safe neighborhoods, easy navigation",
    "Couple": "romantic spots, intimate restaurants, scenic viewpoints",
    "Family": "family-friendly, kid-safe activities, balanced pace",
    "Friends": "group activities, social dining, lively nightlife",
}


@app.post("/api/generate")
def generate_trip(data: GenerateReq):
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise HTTPException(
            status_code=500,
            detail="GEMINI_API_KEY is not configured. Add it to your .env file and restart the server.",
        )

    prompt = f"""You are an expert travel planner. Generate a detailed {data.duration}-day travel itinerary for {data.destination}{f', {data.country}' if data.country else ''}.

Travel Profile:
- Budget: {data.budget} ({BUDGET_GUIDE[data.budget]})
- Travelers: {data.companions} ({COMPANION_GUIDE[data.companions]})
- Interests: {', '.join(data.interests)}
- Duration: {data.duration} days
{f'- Start Date: {data.startDate}' if data.startDate else ''}

Return ONLY valid JSON matching this exact structure:
{{
  "destination": "City Name",
  "country": "Country Name",
  "duration": {data.duration},
  "budget": "{data.budget}",
  "companions": "{data.companions}",
  "interests": {json.dumps(data.interests)},
  "summary": "2-3 sentence overview of this trip",
  "highlights": ["highlight 1", "highlight 2", "highlight 3", "highlight 4"],
  "totalEstimatedCost": 1200,
  "currency": "USD",
  "days": [
    {{
      "day": 1,
      "theme": "Arrival & Iconic Landmarks",
      "morning": [
        {{
          "id": "d1-m1",
          "name": "Activity Name",
          "description": "Detailed description",
          "duration": "2 hours",
          "estimatedCost": 15,
          "category": "Culture",
          "address": "Full street address",
          "lat": 48.8584,
          "lng": 2.2945,
          "tips": "Helpful insider tip"
        }}
      ],
      "afternoon": [
        {{
          "id": "d1-a1",
          "name": "Activity Name",
          "description": "Detailed description",
          "duration": "2.5 hours",
          "estimatedCost": 25,
          "category": "History",
          "address": "Full street address",
          "lat": 48.8606,
          "lng": 2.3376,
          "tips": "Helpful insider tip"
        }}
      ],
      "evening": [
        {{
          "id": "d1-e1",
          "name": "Activity Name",
          "description": "Detailed description",
          "duration": "2 hours",
          "estimatedCost": 20,
          "category": "Nightlife",
          "address": "Full street address",
          "lat": 48.853,
          "lng": 2.3499,
          "tips": "Helpful insider tip"
        }}
      ],
      "breakfast": {{
        "name": "Cafe Name",
        "cuisine": "Local Bakery",
        "priceRange": "$",
        "description": "Cozy breakfast spot",
        "address": "Full address",
        "lat": 48.856,
        "lng": 2.351,
        "mustTry": "Signature pastry"
      }},
      "lunch": {{
        "name": "Bistro Name",
        "cuisine": "Local",
        "priceRange": "$$",
        "description": "Great lunch spot",
        "address": "Full address",
        "lat": 48.861,
        "lng": 2.337,
        "mustTry": "Signature dish"
      }},
      "dinner": {{
        "name": "Restaurant Name",
        "cuisine": "Regional",
        "priceRange": "$$$",
        "description": "Memorable dinner spot",
        "address": "Full address",
        "lat": 48.869,
        "lng": 2.308,
        "mustTry": "Chef's special"
      }},
      "dailyCost": 150
    }}
  ]
}}

Rules:
1. Generate exactly {data.duration} day objects.
2. Each day has 1-2 morning, 1-2 afternoon, and 1-2 evening activities with unique IDs like "d1-m1", "d2-a1".
3. Use REAL, accurate latitude/longitude coordinates for every activity and dining spot.
4. Categories must be one of: Culture, Food, Adventure, Shopping, Nature, History, Art, Nightlife, Relaxation, Sports."""

    try:
        client = genai.Client(api_key=api_key, http_options={"timeout": 40000})
        last_err = None
        for model_name in ("gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-3.7-flash"):
            try:
                response = client.models.generate_content(
                    model=model_name,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        temperature=0.8,
                        response_mime_type="application/json",
                    ),
                )
                raw = (response.text or "").strip()
                raw = raw.removeprefix("```json").removesuffix("```").strip()
                itinerary = json.loads(raw)
                if data.startDate:
                    itinerary["startDate"] = data.startDate
                return {"itinerary": itinerary}
            except Exception as exc:
                last_err = exc
                err_str = str(exc)
                if any(code in err_str for code in ("503", "504", "404", "UNAVAILABLE", "DEADLINE_EXCEEDED")):
                    continue
                raise
        raise last_err
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"AI generation failed: {exc}")


# ---------------------------------------------------------------------------
# Saved Trips Routes
# ---------------------------------------------------------------------------
def format_trip(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "userId": row["user_id"],
        "destination": row["destination"],
        "country": row["country"],
        "imageUrl": row["image_url"],
        "startDate": row["start_date"],
        "duration": row["duration"],
        "budget": row["budget"],
        "companions": row["companions"],
        "interests": json.loads(row["interests"]),
        "itinerary": json.loads(row["itinerary"]),
        "totalCost": row["total_cost"],
        "isPublic": bool(row["is_public"]),
        "shareToken": row["share_token"],
        "createdAt": row["created_at"],
    }


@app.get("/api/trips")
def list_trips(request: Request):
    user = get_current_user(request)
    if not user:
        raise HTTPException(status_code=401, detail="Unauthorized")
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM trips WHERE user_id = ? ORDER BY created_at DESC",
            (user["id"],),
        ).fetchall()
        return {"trips": [format_trip(r) for r in rows]}


@app.post("/api/trips")
def save_trip(data: SaveTripReq, request: Request):
    user = get_current_user(request)
    if not user:
        raise HTTPException(status_code=401, detail="Unauthorized")

    trip_id = secrets.token_hex(10)
    share_token = secrets.token_urlsafe(12)
    now = datetime.now(timezone.utc).isoformat()
    image_url = data.imageUrl or f"https://source.unsplash.com/800x400/?{urllib.parse.quote(data.destination)},travel"

    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO trips (
                id, user_id, destination, country, image_url, start_date,
                duration, budget, companions, interests, itinerary, total_cost,
                is_public, share_token, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                trip_id,
                user["id"],
                data.destination,
                data.country,
                image_url,
                data.startDate,
                data.duration,
                data.budget,
                data.companions,
                json.dumps(data.interests),
                json.dumps(data.itinerary),
                data.totalCost,
                0,
                share_token,
                now,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM trips WHERE id = ?", (trip_id,)).fetchone()
        return {"trip": format_trip(row)}


@app.get("/api/trips/{trip_id}")
def get_trip(trip_id: str, request: Request):
    user = get_current_user(request)
    with get_db() as conn:
        row = conn.execute("SELECT * FROM trips WHERE id = ?", (trip_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Trip not found")
        if not row["is_public"] and (not user or row["user_id"] != user["id"]):
            raise HTTPException(status_code=401, detail="Unauthorized")
        return {"trip": format_trip(row)}


@app.patch("/api/trips/{trip_id}")
def patch_trip(trip_id: str, data: PatchTripReq, request: Request):
    user = get_current_user(request)
    if not user:
        raise HTTPException(status_code=401, detail="Unauthorized")
    with get_db() as conn:
        row = conn.execute("SELECT * FROM trips WHERE id = ?", (trip_id,)).fetchone()
        if not row or row["user_id"] != user["id"]:
            raise HTTPException(status_code=404, detail="Trip not found")
        conn.execute(
            "UPDATE trips SET is_public = ? WHERE id = ?",
            (1 if data.isPublic else 0, trip_id),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM trips WHERE id = ?", (trip_id,)).fetchone()
        return {"trip": format_trip(updated)}


@app.delete("/api/trips/{trip_id}")
def delete_trip(trip_id: str, request: Request):
    user = get_current_user(request)
    if not user:
        raise HTTPException(status_code=401, detail="Unauthorized")
    with get_db() as conn:
        row = conn.execute("SELECT * FROM trips WHERE id = ?", (trip_id,)).fetchone()
        if not row or row["user_id"] != user["id"]:
            raise HTTPException(status_code=404, detail="Trip not found")
        conn.execute("DELETE FROM trips WHERE id = ?", (trip_id,))
        conn.commit()
        return {"ok": True}


@app.get("/api/share/{token}")
def get_shared_trip(token: str):
    with get_db() as conn:
        row = conn.execute(
            "SELECT * FROM trips WHERE share_token = ? AND is_public = 1", (token,)
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Shared trip not found")
        return {"trip": format_trip(row)}


# ---------------------------------------------------------------------------
# SPA Fallback
# ---------------------------------------------------------------------------
@app.get("/favicon.ico")
def favicon():
    return Response(status_code=204)


@app.get("/")
@app.get("/share/{token}")
def serve_spa():
    return FileResponse(str(STATIC_DIR / "index.html"))


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="127.0.0.1", port=int(os.getenv("PORT", "8000")), reload=True)
