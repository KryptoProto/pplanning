// The Google client ID names this site to Google. It is public by design and is not a secret.
export const GOOGLE_CLIENT_ID = '465115150964-2tuhvme3cduvgcg9bmnmq61pes31tq3q.apps.googleusercontent.com';
// Holds locked invitations and answers until they are collected. Its code is in worker/inbox/.
export const INBOX = 'https://shoot-inbox.page-gate.workers.dev';
// Keeps the Google Drive sign-in going. Its code is in worker/signin/.
export const SIGNIN = 'https://planner-signin.page-gate.workers.dev';
export const SCOPE = 'https://www.googleapis.com/auth/drive.file';
// Looks up posts on X. It holds the X key and only answers someone who is signed in. If this changes, change connect-src in index.html too. Leave it empty to hide saving from X.
export const X_LOOKUP = 'https://x-lookup.page-gate.workers.dev';
