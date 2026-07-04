# CRC NSW Recorded Crime Dashboard

Static single-page dashboard for the Community Restorative Centre (CRC), built with HTML, CSS, and vanilla JavaScript for GitHub Pages deployment.

## Files

- `index.html`
- `styles.css`
- `script.js`

## Deploy to GitHub Pages

1. Create a GitHub repository and add these files to the repository root.
2. Push the repository to GitHub.
3. In GitHub, open `Settings` -> `Pages`.
4. Under `Build and deployment`, set `Source` to `Deploy from a branch`.
5. Select the main branch and the `/ (root)` folder, then save.
6. GitHub Pages will publish the dashboard as a static site.

## Data Source

The app fetches data client-side from this published Google Sheet CSV:

`https://docs.google.com/spreadsheets/d/e/2PACX-1vRcG4vwMfzcXx-L1BubkjtLJbJZUcygBLJd_TNseTX-M0s9oK522gWuLf3_flyydwb6ySFgnlUozBSG/pub?output=csv`

## Swap the CSV URL

Update the `CSV_URL` constant at the top of `script.js`.

## Notes

- No backend or build step is required.
- Libraries are loaded from CDN: PapaParse and Plotly.js.
- The dashboard reshapes the source CSV in-browser from wide monthly columns into long-format records.
