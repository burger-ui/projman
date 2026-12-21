# CampusFix

CampusFix implements the Smart Campus Facility Issue Reporting and Resolution Tracking System proposed for PUP Biñan Campus. The demo uses fictional campus accounts and sample facility reports.

## Run locally

With the project in `C:\xampp\htdocs\projman`, start **Apache** in the XAMPP Control Panel and open [CampusFix on localhost](http://localhost/projman/index.html). Apache serves the pages and starts Node.js for API requests. Node.js 22.13 or newer must be installed.

To use the standalone Node server, run this command from the project folder in PowerShell.

```powershell
npm.cmd start
```

Open [CampusFix on port 8080](http://127.0.0.1:8080/) and keep the terminal open. Both local entry points use the same SQLite data folder. There is no dependency installation step.

## Try the workflow

1. Choose **Student** under **Explore the demo**. Open **New report**, enter the title, category, campus location, and description, and optionally add a JPEG, PNG, or WebP photo up to 5 MB. Submit the report and keep the report ID.
2. Sign out and choose **Admin**. Open **Awaiting assignment** on the overview, find the report by its ID or title, and click **Assign technician**. Choose **Jamie Cruz** and save the assignment. The report moves from **Submitted** to **Assigned**.
3. Sign out and choose **Maintenance**. This demo signs you in as **Jamie Cruz**. Open **Assigned reports** and click **Update status** on the report. Save **In Progress** when work starts. Then choose **Resolved**, record the work completed, and save the update.
4. Sign back in as **Student** and open **My reports** to see the current status, resolution, and timestamped activity.
5. Use **Analytics** as Admin to review status counts, categories, priorities, turnaround, and CSV export. Use **User accounts** to create users, change roles, reset passwords, or deactivate accounts. Reassign any open work before deactivating its technician.

Student, faculty, and staff accounts can submit and track their own reports. Maintenance accounts can view and update their assigned reports. Administrators can review all reports, manage assignments and priorities, record progress, and manage accounts.

Browser tabs on the same site share a sign-in. Use separate browser profiles to keep each role open at the same time. Use **Refresh reports** to pick up a report or assignment while its list is open.

## Configure a clean local workspace

Create a `.env` file next to `package.json`. Point `CAMPUS_DATA_DIR` at a fresh, private folder when switching from the sample workspace to campus data. Local accounts and uploaded images stay on the machine running the server.

```dotenv
PORT=8080
DEMO_MODE=off
CAMPUS_DATA_DIR=C:/path/to/campusfix-data
CAMPUS_ADMIN_NAME=Campus Administrator
CAMPUS_ADMIN_EMAIL=
CAMPUS_ADMIN_PASSWORD=
```

Set your administrator email and a unique password of at least 12 characters before the first start. The server creates the first administrator if the database has no regular administrator. Remove the initial password from `.env` after successful sign-in. The administrator can create individual accounts from the website.

Stop Apache and any standalone CampusFix server before copying or restoring the entire data folder. Keep the SQLite database and the `photos` directory together. Restart the server after restoration and verify a report, its photo, and its activity history.

## Deploy to Cloudflare Workers

CampusFix runs as a single Worker that serves the browser app and the API. D1 stores accounts, reports, and history. A private R2 bucket stores report photos.

Use Node.js 22.19 or newer for Wrangler. Run these commands from the repository root. In Windows PowerShell, use `npm.cmd` and `npx.cmd` if script execution is disabled.

```sh
npm ci
npm run dev:cloudflare
```

Open the local URL printed by Wrangler. The command applies the schema before starting the Worker. Its D1 and R2 data stays in `.wrangler/` and is separate from the XAMPP and standalone Node data.

The Wrangler configuration targets `projman`. In the same Cloudflare account, go to **Storage & databases → R2 → Overview**, enable R2 if needed, and create a private bucket named `campusfix-photos`. If CampusFix photos are already in another bucket, set its name as `bucket_name` in the `[[r2_buckets]]` block.

The deploy command applies migrations before uploading the Worker, so `campusfix-db` must exist first. Reuse the database if a previous build already provisioned it. To create any missing resources from the CLI, sign in and run the corresponding create command.

```sh
npx wrangler login
npx wrangler d1 create campusfix-db
npx wrangler r2 bucket create campusfix-photos
```

For an existing database with a different name, set its `database_name` and `database_id` in the `[[d1_databases]]` block. Keep the binding names `DB` and `BUCKET`. Then apply the remote migrations and publish the Worker.

```sh
npm run deploy
```

Open the `workers.dev` URL printed by Wrangler.

For automatic deploys from GitHub, open **Workers & Pages → projman → Settings → Builds** and connect the GitHub repository. If the dashboard says the project is disconnected, reauthorize the Cloudflare GitHub app for the repository and reconnect it in Builds. Use the repository root, branch `main`, and `npm run deploy` as the production deploy command. Leave the build command blank because Wrangler already runs the build from `wrangler.toml`. The build API token needs permission to apply D1 migrations and deploy the Worker. If the same repository is connected to another Worker, use `projman` for this production deployment and run its build after saving the settings.

The checked-in configuration enables public demo accounts for sample data. For a campus workspace, use fresh D1 and R2 resources, set `DEMO_MODE = "off"` in `wrangler.toml`, and deploy. Set the initial administrator's email and a unique password of 12–128 characters in Worker secrets.

```sh
npx wrangler secret put CAMPUS_ADMIN_EMAIL
npx wrangler secret put CAMPUS_ADMIN_PASSWORD
```

Sign in at the Worker URL with those credentials to create the first administrator. Then remove the bootstrap secrets. The administrator's saved account continues to work.

```sh
npx wrangler secret delete CAMPUS_ADMIN_PASSWORD
npx wrangler secret delete CAMPUS_ADMIN_EMAIL
```

See [Cloudflare's D1 migration guide](https://developers.cloudflare.com/d1/reference/migrations/) and [Workers Builds configuration](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/) for the corresponding Cloudflare settings.

## Implementation and verification

The A1 proposal and A2 scope define the five modules. A3 and A4 describe the project schedule and budget. A5–A8 inform validation, role checks, activity history, and the release criteria. The A7 and A8 figures describe simulated project monitoring and change decisions.

- `public/` contains the browser application.
- `server/api.mjs` contains the workflow and authorization rules.
- `.htaccess` and `xampp.php` connect the localhost XAMPP routes to the API. Apache startup and request errors appear in `.data/xampp.log` when they reach the Node worker.
- `drizzle/0000_campusfix.sql` defines users, sessions, reports, and report history.
- `npm.cmd test` verifies the core workflow, role boundaries, attachment validation, account changes, and persistence.
- `npm.cmd run build` packages the browser and API as a Worker. The Sites configuration binds D1 for records and R2 for images. Hosted and local records are stored separately.
