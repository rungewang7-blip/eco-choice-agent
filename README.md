# EcoChoice

Final-year project: a privacy-first web app for exploring "what-if" carbon-footprint scenarios.

You enter yearly activities (food, transport, home energy, items), see an estimate in kg CO₂e, and compare up to four scenarios. Every number is *activity amount × published emission factor*, and each activity shows its source. No account or API key is needed.

## Features

- **Scenarios:** create, rename, duplicate and delete scenarios. They are stored only in your browser (IndexedDB).
- **Item catalog:** enter amounts in g, kg, ml, km, kWh or as a count, depending on the item.
- **Results:** totals by category, the calculation behind each number, and up to three ways to reduce the total.
- **Comparison chart:** up to four scenarios with a reference line. Double-click the chart to zoom in.

## How it works

```
data/factors.csv → SQLite → FastAPI (read-only API) → Vue app (all calculations run in the browser)
```

| Folder or file | Content |
|---|---|
| `main.py`, `reference.py` | API and versioned factor import |
| `benchmark_admin.py`, `scripts/` | Optional tool for managing benchmark sources |
| `data/` | Emission factors and the reference resident |
| `eco-frontend/src/engine/` | Calculation, units, comparison and suggestions (no UI code) |
| `eco-frontend/src/storage/` | Saving scenarios in IndexedDB |

## Run it locally

You need Python 3.10 or later and Node.js 22 (22.22.2 or later), 24 (24.15 or later) or 26.

**1. Backend** (first terminal, in the project folder)

macOS or Linux:

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python bootstrap.py
.venv/bin/python -m uvicorn main:app --port 8000 --no-access-log
```

Windows (PowerShell):

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe bootstrap.py
.venv\Scripts\python.exe -m uvicorn main:app --port 8000 --no-access-log
```

`bootstrap.py` imports `data/factors.csv` into `eco.db`. Run it again whenever the factor version changes.

**2. Frontend** (second terminal; on Windows use `npm.cmd` if PowerShell blocks `npm`)

```bash
cd eco-frontend
npm ci
npm run dev
```

Open http://localhost:5173. The API documentation is at http://127.0.0.1:8000/docs.

## Tests

```bash
.venv/bin/python -m pytest -q                      # backend, in the project folder
cd eco-frontend && npx vitest run && npm run build  # frontend
```

GitHub Actions runs both on every push to `main` and `iteration-2`.

## Settings

All settings are optional environment variables for the backend.

| Variable | Default | Use |
|---|---|---|
| `ECO_DB` | `eco.db` | Database file |
| `RATE_LIMIT` | `120/minute` | Requests allowed per IP address, for all endpoints together |
| `CORS_ORIGINS` | local dev server | Allowed browser origins, separated by commas |
| `ECO_ADMIN_TOKEN` | not set (admin off) | Token for the source manager, at least 32 characters |

## Deployment

The backend runs on Render and the frontend on Netlify. `eco-frontend/public/_redirects` forwards API requests to the backend.

- Run `python bootstrap.py` before the backend starts; otherwise new factors are missing.
- Behind a proxy such as Render, set `FORWARDED_ALLOW_IPS=*`. Without it, all visitors may share one rate limit.

## Limits of the estimates

> Results are estimates based on average emission factors and should not be interpreted as a measurement of your actual carbon footprint.

- The reference line is an illustrative Irish resident, **not a national average**.
- UK transport factors stand in for Irish ones, and food factors are global averages.
- One egg is assumed to weigh 58 g (middle of EU size M).

Sources: DESNZ 2025, SEAI 2025 (provisional), and Poore and Nemecek 2018 via Our World in Data. Details are in [docs/F1_README.md](docs/F1_README.md).

## AI use

See [AI_USAGE.md](AI_USAGE.md).
