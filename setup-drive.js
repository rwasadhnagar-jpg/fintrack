/**
 * setup-drive.js
 * Creates a Google Sheet in YOUR Drive folder and writes GOOGLE_SHEETS_ID to .env
 * Usage: node setup-drive.js
 *
 * NOTE: The Sheet is created inside your shared folder so it is owned by you.
 *       The service account only writes rows — no storage quota needed.
 */
const { google } = require('googleapis');
const fs         = require('fs');
const path       = require('path');

const CREDENTIALS_PATH = path.join(__dirname, 'credentials.json');
const ENV_PATH         = path.join(__dirname, '.env');

// Load existing .env
let envVars = {};
if (fs.existsSync(ENV_PATH)) {
  fs.readFileSync(ENV_PATH, 'utf8').split('\n').forEach(line => {
    const [k, ...v] = line.split('=');
    if (k && v.length) envVars[k.trim()] = v.join('=').trim();
  });
}

const FOLDER_ID = envVars['GOOGLE_DRIVE_FOLDER_ID'] || process.env.GOOGLE_DRIVE_FOLDER_ID;

async function main() {
  if (!fs.existsSync(CREDENTIALS_PATH)) {
    console.error('❌  credentials.json not found.');
    process.exit(1);
  }

  if (!FOLDER_ID) {
    console.error('❌  GOOGLE_DRIVE_FOLDER_ID not set in .env');
    process.exit(1);
  }

  console.log('🔐  Authenticating with Google…');
  const auth = new google.auth.GoogleAuth({
    keyFile: CREDENTIALS_PATH,
    scopes: [
      'https://www.googleapis.com/auth/drive',
      'https://www.googleapis.com/auth/spreadsheets'
    ]
  });

  const drive  = google.drive({ version: 'v3', auth });
  const sheets = google.sheets({ version: 'v4', auth });

  // Check if sheet already exists in the folder
  console.log('🔍  Checking for existing FinTrack Backup sheet…');
  const listRes = await drive.files.list({
    q: `name='FinTrack Backup' and '${FOLDER_ID}' in parents and trashed=false`,
    fields: 'files(id, name)',
    includeItemsFromAllDrives: true,
    supportsAllDrives: true
  });

  let spreadsheetId;

  if (listRes.data.files.length > 0) {
    spreadsheetId = listRes.data.files[0].id;
    console.log('✔  Found existing sheet. ID:', spreadsheetId);
  } else {
    // Create the spreadsheet inside the user's shared folder
    console.log('📊  Creating FinTrack Backup spreadsheet in your Drive folder…');
    const createRes = await drive.files.create({
      supportsAllDrives: true,
      requestBody: {
        name:     'FinTrack Backup',
        mimeType: 'application/vnd.google-apps.spreadsheet',
        parents:  [FOLDER_ID]
      },
      fields: 'id'
    });
    spreadsheetId = createRes.data.id;
    console.log('✔  Spreadsheet created. ID:', spreadsheetId);

    // Rename default "Sheet1" to "Transactions" and add "Users" tab
    const meta     = await sheets.spreadsheets.get({ spreadsheetId });
    const sheet1Id = meta.data.sheets[0].properties.sheetId;

    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: [
          { updateSheetProperties: { properties: { sheetId: sheet1Id, title: 'Transactions' }, fields: 'title' } },
          { addSheet: { properties: { title: 'Users' } } }
        ]
      }
    });

    // Write headers
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: 'RAW',
        data: [
          { range: 'Transactions!A1', values: [['ID','User','Type','Amount','Category','Description','Remark','Date','Created At']] },
          { range: 'Users!A1',        values: [['ID','Username','Email','Total Income','Total Expenses','Balance','Transactions','Joined']] }
        ]
      }
    });
  }

  // Save to .env
  envVars['GOOGLE_SHEETS_ID'] = spreadsheetId;
  const envContent = Object.entries(envVars).map(([k,v]) => `${k}=${v}`).join('\n') + '\n';
  fs.writeFileSync(ENV_PATH, envContent);

  console.log('\n✅  Google Sheets backup is ready!');
  console.log('   Sheet ID :', spreadsheetId);
  console.log('   View at  : https://docs.google.com/spreadsheets/d/' + spreadsheetId);
  console.log('\n👉  Restart the app:  node server.js\n');
}

main().catch(err => {
  console.error('❌  Error:', err.message);
  if (err.message.includes('quota')) {
    console.log('\n💡  The spreadsheet was already created by the service account.');
    console.log('    Please check your Google Drive folder for "FinTrack Backup".');
  }
  process.exit(1);
});
