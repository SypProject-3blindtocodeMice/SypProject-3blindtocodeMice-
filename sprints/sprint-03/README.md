# FurnaView — Sprint 03 review

A six-slide review for a non-technical audience, in the green-and-mint Reveal.js format used in [Sprint 1](../sprint-1/README.md). It covers project Save/Open and drawing custom wall outlines from the [GitHub Sprint 3 milestone](https://github.com/SypProject-3blindtocodeMice/SypProject-3blindtocodeMice-/milestone/5). The diagrams are illustrations, not app screenshots.

## Run the deck

Use Node.js 22.12 or newer. From `sprints/sprint-03/`:

```sh
npm ci
npm run dev
```

Open **http://localhost:5174/**. Use **← / →** to navigate, **S** for speaker view and its notes, and **F** for full screen. Allow pop-ups from the presentation host if speaker view is blocked. Use **Esc** for the slide overview. The ports match Sprint 1; stop that presentation if it is already using them.

```sh
npm run build
npm run preview
```

Preview the production deck at **http://localhost:4174/**. For a PDF fallback, open `http://localhost:4174/?print-pdf` in Edge or Chrome and print to PDF with background graphics enabled. Reveal.js and Vite are MIT-licensed. Once installed, the deck itself uses no CDN, app backend, or database; those are only needed for the live product demo.

## Suggested delivery

| Segment | Time | Focus |
|---|---:|---|
| [What changed](http://localhost:5174/#/title) and [how to use it](http://localhost:5174/#/builder) | 1–2 min | Use the original-layout and renovation-option example to explain Save vs. Save New. |
| [Polygon walls](http://localhost:5174/#/polygon), [what reopens](http://localhost:5174/#/model), and [how drafts work](http://localhost:5174/#/safeguards) | 2 min | Show when a tapered wall is useful and what remains editable after reopening. |
| [Live demo](http://localhost:5174/#/demo) | 3–4 min | Draw a tapered wall, show it in 3D, save, restart, reopen, and edit it again. |

If short on time, explain Save vs. Save New and go straight to the demo. Use the speaker notes for talking points rather than reading the slides aloud.

## Live demo rehearsal

1. Run the app from an up-to-date `dev` checkout that includes [PR #95](https://github.com/SypProject-3blindtocodeMice/SypProject-3blindtocodeMice-/pull/95), separately from the deck. Use a disposable demo database, not someone’s working project. In the app checkout, follow the [database setup instructions](https://github.com/SypProject-3blindtocodeMice/SypProject-3blindtocodeMice-/blob/a150fb3/backend/README.md#development-database) and check that `AddProjectPolygonWalls` has been applied before rehearsing Save/Open. Start the app with `npm ci` in `frontend/`, then `npm run dev` at the app checkout root. Open the **builder** on **5173** and keep the deck on **5174**.
2. In plan view, choose **Polygon wall** and place four corners. Make one end visibly wider than the other. Set the height to `2.7 m`, then click **Finish outline**. Drag one blue corner in 2D, switch to **3D**, and show how the wall rises from that outline.
3. Give the project an unused name and click **Save New**. Restart the backend (or restart `npm run dev` from the demo checkout root), reload the builder, and choose **Browse saved projects → Open**. Point out the wall’s saved shape and height.
4. In **2D**, select the polygon wall and drag another corner. Click **Save**, then **Refresh saved projects**. The same project should appear once, with its revision advanced.

**Fallback if the demo environment is unavailable:** Use the [tapered-wall diagram](http://localhost:5174/#/polygon) and the [demo slide](http://localhost:5174/#/demo) to walk through the result. The [automated restart test](https://github.com/SypProject-3blindtocodeMice/SypProject-3blindtocodeMice-/blob/a150fb3/backend/FurnaView.Api.Tests/PolygonWallTests.cs) verifies that both types of wall can still be edited after reopening.

## References for the presenter

- Building model: [wall conventions](../../docs/MODEL_CONVENTIONS.md) and [model definition](../../docs/MODEL_SCHEMA.md).
- Saving projects: [database setup (#79–#80)](../../backend/README.md#development-database), [builder and backend delivery (#81–#82)](https://github.com/SypProject-3blindtocodeMice/SypProject-3blindtocodeMice-/pull/93), and [persistence tests](../../backend/FurnaView.Api.Tests/ProjectApiTests.cs).
- Drawing and saving polygon walls: [issue #83](https://github.com/SypProject-3blindtocodeMice/SypProject-3blindtocodeMice-/issues/83) and [PR #95, merged into `dev`](https://github.com/SypProject-3blindtocodeMice/SypProject-3blindtocodeMice-/pull/95).
