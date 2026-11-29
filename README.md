# AI Travel Planner (Python + FastAPI)

A lightweight AI Travel Planner powered by **FastAPI**, **SQLite**, **Google Gemini AI**, and **Leaflet** interactive maps.

## Live Demo

View the deployed project here: [AI Travel Planner](https://ai-travel-planner-foxe.vercel.app/)

## Screenshots

### Trip Planning

![AI Travel Planner trip planning page](<img width="1917" height="908" alt="Screenshot 2026-11-29 110342" src="https://github.com/user-attachments/assets/64a58579-184c-4bb5-bbe7-b588cc7c985e" />
)

### Generated Itinerary and Interactive Map

![Generated itinerary and map](<img width="1917" height="912" alt="Screenshot 2026-11-29 110536" src="https://github.com/user-attachments/assets/86115bd4-af3b-474f-9289-0c56e08d39d5" />
)

### Sign In

![Sign-in dialog](<img width="1917" height="905" alt="Screenshot 2026-11-29 110552" src="https://github.com/user-attachments/assets/5d261ba4-7f8a-4109-ac4c-a179e5840752" />
)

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
