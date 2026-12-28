// Microsoft Graph mailbox adapter (app-only / client-credentials flow).
// Reads mail from one mailbox (RFQ_MAILBOX) so the email intake agent never
// talks to Graph directly, and sends the thank-you email (autoReply/thankYou.js). Another adapter (IMAP, Gmail) can expose the same
// functions later without changing the agent.
//
// Required env vars:
//   MS_TENANT_ID      - Directory (tenant) ID of the Entra app
//   MS_CLIENT_ID      - Application (client) ID
//   MS_CLIENT_SECRET  - Client secret VALUE (not the secret ID)
//   RFQ_MAILBOX       - Mailbox to read, e.g. rfq@yourcompany.com

const GRAPH_BASE = "https://graph.microsoft.com/v1.0";

let cachedToken = null; // { accessToken, expiresAt }

const requireEnv = () => {
  const missing = [
    "MS_TENANT_ID",
    "MS_CLIENT_ID",
    "MS_CLIENT_SECRET",
    "RFQ_MAILBOX",
  ].filter((k) => !process.env[k]);
  if (missing.length) {
    throw new Error(`Missing env vars: ${missing.join(", ")}`);
  }
};

//Get an app-only access token, cached until 5 minutes before it expires.
const getAccessToken = async () => {
  requireEnv();
  if (cachedToken && cachedToken.expiresAt > Date.now() + 5 * 60 * 1000) {
    return cachedToken.accessToken;
  }

  const url = `https://login.microsoftonline.com/${process.env.MS_TENANT_ID}/oauth2/v2.0/token`;
  const body = new URLSearchParams({
    client_id: process.env.MS_CLIENT_ID,
    client_secret: process.env.MS_CLIENT_SECRET,
    scope: "https://graph.microsoft.com/.default",
    grant_type: "client_credentials",
  });

  const res = await fetch(url, { method: "POST", body });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(
      `Token request failed: ${data.error} - ${data.error_description}`,
    );
    err.code = data.error;
    throw err;
  }

  cachedToken = {
    accessToken: data.access_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
  return cachedToken.accessToken;
};

//Decode the token payload (no verification) to see which permissions were granted.
const getTokenRoles = async () => {
  const token = await getAccessToken();
  const payload = JSON.parse(
    Buffer.from(token.split(".")[1], "base64url").toString("utf8"),
  );
  return { roles: payload.roles || [], appName: payload.app_displayname };
};

//GET a Graph path relative to the mailbox, e.g. "/messages". mailbox defaults
//to RFQ_MAILBOX; old mails are read from the mailbox they were stored from.
const graphGet = async (path, params = {}, mailbox = process.env.RFQ_MAILBOX) => {
  const token = await getAccessToken();
  mailbox = encodeURIComponent(mailbox);
  const qs = new URLSearchParams(params).toString();
  const url = `${GRAPH_BASE}/users/${mailbox}${path}${qs ? `?${qs}` : ""}`;

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      // Return the body as plain text so the AI extractor gets clean input
      Prefer: 'outlook.body-content-type="text"',
    },
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(
      `Graph ${res.status}: ${data.error?.code} - ${data.error?.message}`,
    );
    err.status = res.status;
    err.code = data.error?.code;
    throw err;
  }
  return data;
};

//GET a Graph path and return the raw bytes (used for $value MIME downloads).
const graphGetRaw = async (path, mailbox = process.env.RFQ_MAILBOX) => {
  const token = await getAccessToken();
  mailbox = encodeURIComponent(mailbox);
  const res = await fetch(`${GRAPH_BASE}/users/${mailbox}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const err = new Error(
      `Graph ${res.status}: ${data.error?.code} - ${data.error?.message}`,
    );
    err.status = res.status;
    err.code = data.error?.code;
    throw err;
  }
  return Buffer.from(await res.arrayBuffer());
};

const PAGE_SIZE = 100;

//List messages in a folder received after `since` (newest first). `top` = only the
//newest ones; top: null = all of them, page by page.
const listMessages = async ({
  folder = "inbox",
  since = null,
  top = 25,
} = {}) => {
  const params = {
    $top: String(top || PAGE_SIZE),
    $orderby: "receivedDateTime desc",
    $select:
      "id,internetMessageId,conversationId,subject,from,toRecipients,receivedDateTime,hasAttachments,isRead,bodyPreview",
  };
  if (since) {
    params.$filter = `receivedDateTime ge ${new Date(since).toISOString()}`;
  }
  const path = `/mailFolders/${folder}/messages`;
  let data = await graphGet(path, params);
  const messages = data.value;
  while (!top && data["@odata.nextLink"]) {
    const next = new URL(data["@odata.nextLink"]).searchParams;
    data = await graphGet(path, Object.fromEntries(next));
    messages.push(...data.value);
  }
  return messages;
};

//A mail gets a new Graph id when it is moved to another folder: find its present id
//anywhere in the mailbox by its internet message id. Null = no longer there.
const findByInternetId = async (internetMessageId, mailbox) => {
  const data = await graphGet(
    "/messages",
    { $filter: `internetMessageId eq '${String(internetMessageId).replace(/'/g, "''")}'`, $select: "id", $top: "1" },
    mailbox,
  );
  return data.value[0]?.id || null;
};

//Read Microsoft Purview sensitivity label names from the msip_labels header,
//e.g. "MSIP_Label_<guid>_Enabled=true; MSIP_Label_<guid>_Name=Confidential; ..."
const parseSensitivityLabels = (msipHeader) =>
  [...(msipHeader || "").matchAll(/MSIP_Label_[^_]+_Name=([^;]+)/gi)].map(
    (m) => m[1].trim(),
  );

//Get one message including its full (plain-text) body and confidentiality markers
//(sensitivity flag, Outlook categories, sensitivity labels).
const getMessage = async (messageId, mailbox) => {
  const msg = await graphGet(`/messages/${messageId}`, {
    $select:
      "id,internetMessageId,conversationId,subject,from,toRecipients,ccRecipients,receivedDateTime,hasAttachments,body,categories,internetMessageHeaders",
    // The Outlook sensitivity flag is not a normal Graph field; it is the MAPI
    // property PidTagSensitivity (0x0036): 0 normal, 1 personal, 2 private, 3 confidential
    $expand: "singleValueExtendedProperties($filter=id eq 'Integer 0x0036')",
  }, mailbox);
  const msip = (msg.internetMessageHeaders || []).find(
    (h) => h.name.toLowerCase() === "msip_labels",
  );
  msg.sensitivityLabels = parseSensitivityLabels(msip?.value);
  const sensitivityValue = (msg.singleValueExtendedProperties || [])[0]?.value;
  msg.sensitivity =
    ["normal", "personal", "private", "confidential"][Number(sensitivityValue)] || "normal";
  delete msg.internetMessageHeaders;
  delete msg.singleValueExtendedProperties;
  return msg;
};

//The whole message as MIME (.eml bytes)
const getMime = (messageId, mailbox) => graphGetRaw(`/messages/${messageId}/$value`, mailbox);

//List attachments with their content.
// kind = "file"  -> PDF, Excel, Word, images, inline screenshots (content = file bytes)
// kind = "email" -> mail forwarded as an attachment (content = raw MIME / .eml bytes,
//                   parse it with mailSource/parseEmail.js to get its body and files)
// kind = "link"  -> OneDrive/SharePoint link attachment (no content)
const getAttachments = async (messageId, mailbox) => {
  const data = await graphGet(`/messages/${messageId}/attachments`, {}, mailbox);
  const result = [];

  for (const a of data.value) {
    const base = {
      id: a.id,
      name: a.name,
      contentType: a.contentType,
      size: a.size,
      isInline: a.isInline,
    };
    const type = a["@odata.type"];

    if (type === "#microsoft.graph.fileAttachment") {
      result.push({
        ...base,
        kind: "file",
        content: Buffer.from(a.contentBytes, "base64"),
      });
    } else if (type === "#microsoft.graph.itemAttachment") {
      // Only mails can be exported as MIME; calendar items/contacts are skipped
      try {
        const mime = await graphGetRaw(
          `/messages/${messageId}/attachments/${a.id}/$value`,
          mailbox,
        );
        result.push({ ...base, kind: "email", content: mime });
      } catch (err) {
        result.push({ ...base, kind: "unsupported", error: err.message });
      }
    } else {
      result.push({ ...base, kind: "link", content: null });
    }
  }
  return result;
};

// ---------------------------------------------------------------------------
// Thank-you email (autoReply/thankYou.js). Reading needs Mail.Read; sending needs
// Mail.Send. Nothing here needs Mail.ReadWrite: no drafts are created.

//What the thank-you step needs to know about one received mail: recipients, the
//headers that mark automatic mail, and the plain-text body to quote.
const getReplyInfo = async (messageId) => {
  const msg = await graphGet(`/messages/${messageId}`, {
    $select:
      "id,internetMessageId,conversationId,subject,from,replyTo,toRecipients,ccRecipients,receivedDateTime,body,internetMessageHeaders",
  });
  const headers = {};
  for (const h of msg.internetMessageHeaders || []) headers[h.name.toLowerCase()] = h.value;
  delete msg.internetMessageHeaders;
  return { ...msg, headers };
};

//All mails of a conversation (inbox, sent items, drafts...), oldest first.
const threadMessages = async (conversationId) => {
  const data = await graphGet("/messages", {
    $filter: `conversationId eq '${String(conversationId).replace(/'/g, "''")}'`,
    $select: "id,from,sentDateTime,receivedDateTime,isDraft",
    $top: "50",
  });
  return data.value || [];
};

//Search the mailbox's Sent Items (e.g. for a domain). Returns recipients and dates.
const searchSentItems = async (term, top = 50) => {
  const data = await graphGet("/mailFolders/sentitems/messages", {
    $search: `"${String(term).replace(/"/g, "")}"`,
    $select: "toRecipients,ccRecipients,sentDateTime",
    $top: String(top),
  });
  return data.value || [];
};

// Graph refuses requests over 4 MB; the MIME is sent base64-encoded
const MAX_REQUEST_BYTES = 4 * 1024 * 1024;

//POST a raw MIME message (Buffer) as base64, the way Graph expects MIME.
const postMime = async (path, mime) => {
  const body = Buffer.from(mime).toString("base64");
  if (body.length > MAX_REQUEST_BYTES - 64 * 1024) {
    const err = new Error(
      `The email is too large for Microsoft Graph (${(body.length / 1048576).toFixed(1)} MB encoded, limit 4 MB). Use smaller brochures or a website link.`,
    );
    err.code = "TooLarge";
    throw err;
  }
  const token = await getAccessToken();
  const mailbox = encodeURIComponent(process.env.RFQ_MAILBOX);
  const res = await fetch(`${GRAPH_BASE}/users/${mailbox}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "text/plain" },
    body,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const err = new Error(`Graph ${res.status}: ${data.error?.code} - ${data.error?.message}`);
    err.status = res.status;
    err.code = data.error?.code;
    throw err;
  }
};

//Reply to a received mail from the mailbox, in its thread, with our own MIME
//(body and attachments). Saved in Sent Items. Needs Mail.Send.
const replyWithMime = (messageId, mime) => postMime(`/messages/${messageId}/reply`, mime);

//Send a new mail from the mailbox (used for "send a test to me"). Needs Mail.Send.
const sendMime = (mime) => postMime("/sendMail", mime);

module.exports = {
  findByInternetId,
  parseSensitivityLabels,
  getAccessToken,
  getTokenRoles,
  listMessages,
  getMessage,
  getMime,
  getAttachments,
  getReplyInfo,
  threadMessages,
  searchSentItems,
  replyWithMime,
  sendMime,
};
