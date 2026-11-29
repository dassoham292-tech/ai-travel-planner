# AI Travel Planner (Python + FastAPI)

A lightweight AI Travel Planner powered by **FastAPI**, **SQLite**, **Google Gemini AI**, and **Leaflet** interactive maps.

## Live Demo

View the deployed project here: [AI Travel Planner](https://ai-travel-planner-foxe.vercel.app/)

## Screenshots

### Trip Planning

![AI Travel Planner trip planning page](screenshots/trip-planning.png)

### Generated Itinerary and Interactive Map

![Generated itinerary and map](screenshots/generated-itinerary-map.png)

### Sign In

![Sign-in dialog](screenshots/sign-in.png)

## Setup & Run

1. Create and activate a virtual environment:
   ```powershell
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   ```
2. Install dependencies:
   ```powershell
   pip install -r requirements.txt
   ```
3. Add your `GEMINI_API_KEY` to `.env`.
4. Start the server:
   ```powershell
   python main.py
   ```
5. Open `http://127.0.0.1:8000` in your browser.
