# FurnaView

To build and test the entire app from the repository root, run `npm run build`.
This requires the .NET 10 SDK and Node.js 24. The command tests the backend,
installs and tests the frontend, then typechecks and produces `frontend/dist/`.

To start both the API and the frontend locally, run `npm run dev` from the
repository root and open the URL Vite prints (usually http://localhost:5173).
The API listens on http://localhost:5080. Press Ctrl+C to stop both servers.
The dev command installs frontend dependencies from the lockfile and applies
pending migrations to the default local SQLite database before either server
starts. The build does not modify that database. See the [database setup guide](backend/README.md#development-database)
for custom databases and [`frontend/`](frontend/README.md) for controls.

Sprint reviews live in [`sprints/`](sprints/README.md), starting with the [Sprint 1 Reveal.js presentation](sprints/sprint-1/README.md).
