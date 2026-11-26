import { ErpDatabase } from '../types/erp';

export const DRIVE_SYNC_FILENAME = 'Karan_Life_Care_ERP_Sync.json';
const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

export interface DriveFileMeta {
  id: string;
  name: string;
  modifiedTime: string;
  size?: string;
}

export async function findSyncFile(accessToken: string): Promise<DriveFileMeta | null> {
  const q = encodeURIComponent(`name = '${DRIVE_SYNC_FILENAME}' and trashed = false`);
  const fields = encodeURIComponent('files(id, name, modifiedTime, size)');
  const res = await fetch(
    `${DRIVE_FILES_API}?q=${q}&fields=${fields}&orderBy=modifiedTime desc&pageSize=5`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Drive search failed (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as { files?: DriveFileMeta[] };
  return data.files && data.files.length > 0 ? data.files[0] : null;
}

export async function downloadSyncFile(accessToken: string, fileId: string): Promise<ErpDatabase> {
  const res = await fetch(`${DRIVE_FILES_API}/${fileId}?alt=media`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Drive download failed (${res.status}): ${errText}`);
  }

  const parsed = (await res.json()) as ErpDatabase;
  if (!parsed || !parsed.company || !Array.isArray(parsed.items)) {
    throw new Error('The Google Drive sync file is invalid or corrupted.');
  }
  return parsed;
}

export async function uploadSyncFile(
  accessToken: string,
  database: ErpDatabase,
  existingFileId?: string | null
): Promise<DriveFileMeta> {
  const metadata = {
    name: DRIVE_SYNC_FILENAME,
    mimeType: 'application/json',
    description: 'Karan Life Care MARG ERP Offline Cloud Sync Snapshot',
  };

  const boundary = 'karan_erp_sync_boundary_' + Date.now();
  const payloadJson = JSON.stringify(database, null, 2);

  const multipartBody =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${payloadJson}\r\n` +
    `--${boundary}--`;

  const url = existingFileId
    ? `${DRIVE_UPLOAD_API}/${existingFileId}?uploadType=multipart&fields=id,name,modifiedTime,size`
    : `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,modifiedTime,size`;

  const method = existingFileId ? 'PATCH' : 'POST';

  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Drive upload failed (${res.status}): ${errText}`);
  }

  return (await res.json()) as DriveFileMeta;
}

export async function deleteSyncFile(accessToken: string, fileId: string): Promise<void> {
  const res = await fetch(`${DRIVE_FILES_API}/${fileId}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!res.ok && res.status !== 404) {
    const errText = await res.text();
    throw new Error(`Google Drive delete failed (${res.status}): ${errText}`);
  }
}
