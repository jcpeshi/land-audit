import { initializeApp, getApps, getApp } from 'firebase/app';
import { 
  getAuth, 
  signInWithPopup, 
  GoogleAuthProvider, 
  onAuthStateChanged, 
  User, 
  signOut 
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

// Initialize Firebase App instance safely (singleton)
const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
export const auth = getAuth(app);

// Provider with required Google Drive scope
const provider = new GoogleAuthProvider();
provider.addScope('https://www.googleapis.com/auth/drive.file');
provider.setCustomParameters({
  prompt: 'select_account'
});

let cachedAccessToken: string | null = null;
let isSigningIn = false;

export interface DriveUploadResult {
  fileId: string;
  fileName: string;
  folderId?: string;
  folderName: string;
  webViewLink?: string;
}

/**
 * Initialize auth listener
 */
export const initAuthListener = (
  onSuccess?: (user: User, token: string | null) => void,
  onSignedOut?: () => void
) => {
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      if (onSuccess) onSuccess(user, cachedAccessToken);
    } else {
      cachedAccessToken = null;
      if (onSignedOut) onSignedOut();
    }
  });
};

/**
 * Sign in with Google to get Drive access token
 */
export const signInWithGoogleDrive = async (): Promise<{ user: User; accessToken: string }> => {
  if (isSigningIn) {
    throw new Error('Sign-in is already in progress.');
  }
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not acquire Google Drive access token.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

/**
 * Get the active access token or trigger sign-in if expired/missing
 */
export const getOrRefreshAccessToken = async (): Promise<string> => {
  if (cachedAccessToken) {
    return cachedAccessToken;
  }
  const { accessToken } = await signInWithGoogleDrive();
  return accessToken;
};

/**
 * Check if the active access token is present
 */
export const getCachedAccessToken = (): string | null => {
  return cachedAccessToken;
};

/**
 * Helper to identify popup blocked errors
 */
export const isAuthPopupBlocked = (error: any): boolean => {
  return error?.code === 'auth/popup-blocked' || 
         (typeof error?.message === 'string' && error.message.includes('popup-blocked'));
};

/**
 * Helper to identify insufficient permission / scope errors
 */
export const isInsufficientScopeError = (error: any): boolean => {
  const msg = typeof error === 'string' ? error : (error?.message || '');
  return msg.includes('insufficient authentication scopes') || 
         msg.includes('insufficientPermissions') ||
         msg.includes('PERMISSION_DENIED');
};

/**
 * Invalidate cached token when permissions are stale
 */
export const clearCachedToken = (): void => {
  cachedAccessToken = null;
};

/**
 * Sign out and clear cached token
 */
export const signOutGoogle = async (): Promise<void> => {
  await signOut(auth);
  cachedAccessToken = null;
};

/**
 * Find or create a specific folder in Google Drive safely with drive.file scope
 */
export const getOrCreateFolder = async (
  accessToken: string,
  folderName: string = 'Land Discrepancy Audits'
): Promise<string> => {
  const storageKey = `gdrive_folder_${folderName.replace(/\s+/g, '_')}`;
  
  // 1. Try reusing folder ID created by this app in previous sessions
  const cachedFolderId = localStorage.getItem(storageKey);
  if (cachedFolderId) {
    try {
      const checkRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${cachedFolderId}?fields=id,name,trashed`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (checkRes.ok) {
        const checkData = await checkRes.json();
        if (!checkData.trashed) {
          return checkData.id;
        }
      }
    } catch {
      // Cached ID invalid or deleted; continue to create
    }
  }

  // 2. Attempt lightweight search without spaces=drive (wrapped in try/catch to never crash on drive.file)
  try {
    const query = `mimeType='application/vnd.google-apps.folder' and name='${folderName.replace(/'/g, "\\'")}' and trashed=false`;
    const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name)`;
    
    const searchRes = await fetch(searchUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json'
      }
    });

    if (searchRes.ok) {
      const searchData = await searchRes.json();
      if (searchData.files && searchData.files.length > 0) {
        const foundId = searchData.files[0].id;
        localStorage.setItem(storageKey, foundId);
        return foundId;
      }
    }
  } catch (err) {
    console.warn('Folder search skipped, proceeding to create folder:', err);
  }

  // 3. Create the folder using POST /files (drive.file scope explicitly permits file & folder creation)
  try {
    const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder'
      })
    });

    if (createRes.ok) {
      const createdData = await createRes.json();
      if (createdData?.id) {
        localStorage.setItem(storageKey, createdData.id);
        return createdData.id;
      }
    } else {
      const errText = await createRes.text();
      console.warn('Could not create folder in Drive, will upload to root:', errText);
    }
  } catch (err) {
    console.warn('Folder creation exception, will fallback to root:', err);
  }

  // Return empty string to fallback to uploading in the user's Drive root directory
  return '';
};

/**
 * Upload an Excel file Blob directly to Google Drive in the specified folder (or root fallback)
 */
export const uploadExcelToDrive = async (
  blob: Blob,
  fileName: string,
  folderName: string = 'Land Discrepancy Audits',
  tokenParam?: string
): Promise<DriveUploadResult> => {
  const token = tokenParam || (await getOrRefreshAccessToken());
  const folderId = await getOrCreateFolder(token, folderName);

  const boundary = '-------314159265358979323846';
  const metadata: Record<string, any> = {
    name: fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  };

  // If a folder was created/found, place file inside it; otherwise upload to root
  if (folderId) {
    metadata.parents = [folderId];
  }

  const multipartBody = new Blob([
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n`,
    blob,
    `\r\n--${boundary}--`
  ], { type: `multipart/related; boundary=${boundary}` });

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink,parents',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`
      },
      body: multipartBody
    }
  );

  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    console.error('Google Drive Upload error:', errText);
    if (uploadRes.status === 401 || uploadRes.status === 403) {
      clearCachedToken();
      throw new Error(`Google Drive permission error (${uploadRes.status}): Please re-connect Google Drive and ensure permissions are granted.`);
    }
    throw new Error(`Google Drive upload failed: ${uploadRes.statusText}`);
  }

  const fileData = await uploadRes.json();
  return {
    fileId: fileData.id,
    fileName: fileData.name,
    folderId: folderId || undefined,
    folderName: folderId ? folderName : 'My Drive (Root)',
    webViewLink: fileData.webViewLink || (fileData.id ? `https://drive.google.com/file/d/${fileData.id}/view` : undefined)
  };
};
