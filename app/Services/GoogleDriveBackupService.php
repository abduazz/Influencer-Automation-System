<?php

namespace App\Services;

use Google\Auth\Credentials\ServiceAccountCredentials;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class GoogleDriveBackupService
{
    /**
     * 8 MB chunk size for Google Drive Resumable Upload API (must be a multiple of 256 KB).
     */
    protected const CHUNK_SIZE_BYTES = 8 * 1024 * 1024;

    protected const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

    /**
     * Check whether Google Drive backup upload is configured in .env / config.
     */
    public function isConfigured(): bool
    {
        if ($this->hasOAuthCredentials()) {
            return true;
        }

        // Service account only works with Google Workspace Shared Drives (requires explicit opt-in + folder ID)
        $useServiceAccount = (bool) config('services.google.drive.use_service_account', false);
        $folderId = trim((string) config('services.google.drive.folder_id', ''));

        return $useServiceAccount && $folderId !== '' && $this->hasServiceAccountCredentials();
    }

    public function hasOAuthCredentials(): bool
    {
        return trim((string) config('services.google.drive.client_id', '')) !== ''
            && trim((string) config('services.google.drive.client_secret', '')) !== ''
            && trim((string) config('services.google.drive.refresh_token', '')) !== '';
    }

    public function hasServiceAccountCredentials(): bool
    {
        $jsonKey = config('services.google.service_account_json');
        if (!empty($jsonKey)) {
            return true;
        }

        return file_exists(storage_path('app/google-service-account.json'));
    }

    /**
     * Obtain a valid Google Drive OAuth2 access token.
     */
    public function getAccessToken(): string
    {
        if ($this->hasOAuthCredentials()) {
            return $this->fetchOAuthAccessToken();
        }

        if ((bool) config('services.google.drive.use_service_account', false) && $this->hasServiceAccountCredentials()) {
            return $this->fetchServiceAccountAccessToken();
        }

        throw new \RuntimeException(
            'Google Drive не настроен. Укажите GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET и GOOGLE_DRIVE_REFRESH_TOKEN в .env'
        );
    }

    protected function fetchOAuthAccessToken(): string
    {
        $response = Http::timeout(20)->asForm()->post('https://oauth2.googleapis.com/token', [
            'client_id' => trim((string) config('services.google.drive.client_id')),
            'client_secret' => trim((string) config('services.google.drive.client_secret')),
            'refresh_token' => trim((string) config('services.google.drive.refresh_token')),
            'grant_type' => 'refresh_token',
        ]);

        if (!$response->successful()) {
            $err = $response->json('error_description') ?? $response->json('error') ?? $response->body();
            throw new \RuntimeException("Google OAuth token refresh failed (HTTP {$response->status()}): {$err}");
        }

        $token = $response->json('access_token');
        if (!is_string($token) || $token === '') {
            throw new \RuntimeException('Google OAuth response did not include access_token.');
        }

        return $token;
    }

    protected function fetchServiceAccountAccessToken(): string
    {
        $jsonKey = config('services.google.service_account_json');
        if (empty($jsonKey)) {
            $filePath = storage_path('app/google-service-account.json');
            if (!file_exists($filePath)) {
                throw new \RuntimeException("Google service account file not found at {$filePath}");
            }
            $jsonKey = file_get_contents($filePath);
        }

        $decoded = json_decode(trim((string) $jsonKey, "'\""), true);
        if (json_last_error() !== JSON_ERROR_NONE || !is_array($decoded)) {
            throw new \RuntimeException('Invalid Google Service Account JSON: ' . json_last_error_msg());
        }

        $credentials = new ServiceAccountCredentials(self::DRIVE_SCOPE, $decoded);
        $tokenInfo = $credentials->fetchAuthToken();

        if (empty($tokenInfo['access_token'])) {
            throw new \RuntimeException('Failed to obtain Google Service Account access token for Drive.');
        }

        return (string) $tokenInfo['access_token'];
    }

    /**
     * Build the browser authorization URL for one-time OAuth setup (php artisan gdrive:auth).
     */
    public static function buildAuthorizationUrl(string $clientId, string $redirectUri = 'http://localhost'): string
    {
        $query = http_build_query([
            'client_id' => trim($clientId),
            'redirect_uri' => $redirectUri,
            'response_type' => 'code',
            'scope' => self::DRIVE_SCOPE,
            'access_type' => 'offline',
            'prompt' => 'consent',
        ]);

        return 'https://accounts.google.com/o/oauth2/v2/auth?' . $query;
    }

    /**
     * Exchange a one-time OAuth authorization code for a refresh_token.
     */
    public static function exchangeAuthorizationCode(
        string $clientId,
        string $clientSecret,
        string $code,
        string $redirectUri = 'http://localhost'
    ): array {
        $response = Http::timeout(20)->asForm()->post('https://oauth2.googleapis.com/token', [
            'client_id' => trim($clientId),
            'client_secret' => trim($clientSecret),
            'code' => trim($code),
            'redirect_uri' => $redirectUri,
            'grant_type' => 'authorization_code',
        ]);

        if (!$response->successful()) {
            $err = $response->json('error_description') ?? $response->json('error') ?? $response->body();
            throw new \RuntimeException("Google OAuth code exchange failed (HTTP {$response->status()}): {$err}");
        }

        return (array) $response->json();
    }

    /**
     * Upload a local backup file to Google Drive via Resumable Upload API (8 MB chunks).
     *
     * @return array{file_id: string, name: string, web_view_link: string, download_link: string, size: int}
     */
    public function uploadFile(string $filePath, ?string $remoteName = null): array
    {
        if (!file_exists($filePath) || !is_readable($filePath)) {
            throw new \RuntimeException("Backup file does not exist or is unreadable: {$filePath}");
        }

        $totalSize = (int) filesize($filePath);
        if ($totalSize <= 0) {
            throw new \RuntimeException("Backup file is empty: {$filePath}");
        }

        $fileName = $remoteName ?: basename($filePath);
        $mimeType = $this->detectMimeType($fileName);
        $accessToken = $this->getAccessToken();

        // Resolve dedicated root backup folder (configured ID or auto-created "IAS Database Backups")
        // and optional YYYY-MM monthly subfolder so files never clutter Drive root
        $rootFolderId = $this->resolveRootBackupFolderId($accessToken);
        $targetFolderId = $rootFolderId;
        if ($targetFolderId !== '' && (bool) config('services.google.drive.organize_by_month', true)) {
            $monthFolder = now()->format('Y-m');
            $targetFolderId = $this->findOrCreateFolder($accessToken, $monthFolder, $rootFolderId);
        }

        // 1. Initiate Resumable Upload session
        $metadata = ['name' => $fileName];
        if ($targetFolderId !== '') {
            $metadata['parents'] = [$targetFolderId];
        }

        $initUrl = 'https://www.googleapis.com/upload/drive/v3/files?' . http_build_query([
            'uploadType' => 'resumable',
            'supportsAllDrives' => 'true',
            'fields' => 'id,name,webViewLink,webContentLink,size',
        ]);

        $initResponse = Http::timeout(30)
            ->withToken($accessToken)
            ->withHeaders([
                'X-Upload-Content-Type' => $mimeType,
                'X-Upload-Content-Length' => (string) $totalSize,
            ])
            ->post($initUrl, $metadata);

        if (!$initResponse->successful()) {
            $err = $initResponse->json('error.message') ?? $initResponse->body();
            throw new \RuntimeException("Google Drive upload init failed (HTTP {$initResponse->status()}): {$err}");
        }

        $uploadUrl = $initResponse->header('Location');
        if (empty($uploadUrl)) {
            throw new \RuntimeException('Google Drive resumable upload did not return a Location URL.');
        }

        // 2. Stream file in 8 MB chunks to keep server RAM usage low
        $handle = @fopen($filePath, 'rb');
        if (!$handle) {
            throw new \RuntimeException("Cannot open backup file for Google Drive upload: {$filePath}");
        }

        $offset = 0;
        $uploadedData = null;

        try {
            while ($offset < $totalSize) {
                $chunkLen = min(self::CHUNK_SIZE_BYTES, $totalSize - $offset);
                $chunk = $this->readExactBytes($handle, $chunkLen);
                $actualLen = strlen($chunk);
                if ($actualLen === 0) {
                    break;
                }

                $endByte = $offset + $actualLen - 1;
                $contentRange = "bytes {$offset}-{$endByte}/{$totalSize}";

                $chunkResponse = Http::timeout(120)
                    ->withHeaders([
                        'Content-Type' => $mimeType,
                        'Content-Length' => (string) $actualLen,
                        'Content-Range' => $contentRange,
                    ])
                    ->withBody($chunk, $mimeType)
                    ->put($uploadUrl);

                $status = $chunkResponse->status();

                if ($status === 308) {
                    // Chunk accepted, continue with next range
                    $offset += $actualLen;
                    continue;
                }

                if ($status === 200 || $status === 201) {
                    $uploadedData = (array) $chunkResponse->json();
                    $offset += $actualLen;
                    break;
                }

                $err = $chunkResponse->json('error.message') ?? $chunkResponse->body();
                throw new \RuntimeException("Google Drive chunk upload failed at {$contentRange} (HTTP {$status}): {$err}");
            }
        } finally {
            fclose($handle);
        }

        if (empty($uploadedData['id'])) {
            throw new \RuntimeException('Google Drive upload completed without returning a file ID.');
        }

        $fileId = (string) $uploadedData['id'];

        // 3. Optional public-by-link permission (DISABLED by default for security/PII protection)
        if ((bool) config('services.google.drive.public_link', false)) {
            $this->makeFileReadableByLink($accessToken, $fileId);
        }

        // 4. Optional cloud retention cleanup (disabled by default when retention_days <= 0)
        $retentionDays = (int) config('services.google.drive.retention_days', 0);
        if ($retentionDays > 0 && $targetFolderId !== '') {
            $this->cleanupOldDriveBackups($accessToken, $targetFolderId, $retentionDays);
        }

        $webViewLink = !empty($uploadedData['webViewLink'])
            ? (string) $uploadedData['webViewLink']
            : "https://drive.google.com/file/d/{$fileId}/view";

        $downloadLink = !empty($uploadedData['webContentLink'])
            ? (string) $uploadedData['webContentLink']
            : "https://drive.google.com/uc?export=download&id={$fileId}";

        return [
            'file_id' => $fileId,
            'name' => (string) ($uploadedData['name'] ?? $fileName),
            'web_view_link' => $webViewLink,
            'download_link' => $downloadLink,
            'size' => (int) ($uploadedData['size'] ?? $totalSize),
        ];
    }

    /**
     * Resolve configured root backup folder ID or auto-create a dedicated folder
     * ("IAS Database Backups") so backups never land in the root of Google Drive.
     */
    protected function resolveRootBackupFolderId(string $accessToken): string
    {
        $configuredId = trim((string) config('services.google.drive.folder_id', ''));
        if ($configuredId !== '') {
            return $configuredId;
        }

        $folderName = trim((string) config('services.google.drive.folder_name', 'IAS Database Backups'));
        if ($folderName === '') {
            $folderName = 'IAS Database Backups';
        }

        return $this->findOrCreateFolder($accessToken, $folderName, null);
    }

    /**
     * Find an existing Google Drive folder by exact name (optionally inside a parent folder) or create it.
     */
    protected function findOrCreateFolder(string $accessToken, string $name, ?string $parentId): string
    {
        $safeName = str_replace(["\\", "'"], ["\\\\", "\\'"], $name);
        $queryParts = [
            "mimeType = 'application/vnd.google-apps.folder'",
            "name = '{$safeName}'",
            'trashed = false',
        ];
        if ($parentId !== null && $parentId !== '') {
            $safeParent = str_replace(["\\", "'"], ["\\\\", "\\'"], $parentId);
            $queryParts[] = "'{$safeParent}' in parents";
        } else {
            $queryParts[] = "'root' in parents";
        }

        $listRes = Http::timeout(20)
            ->withToken($accessToken)
            ->get('https://www.googleapis.com/drive/v3/files', [
                'q' => implode(' and ', $queryParts),
                'fields' => 'files(id,name)',
                'supportsAllDrives' => 'true',
                'includeItemsFromAllDrives' => 'true',
                'pageSize' => 1,
            ]);

        if ($listRes->successful()) {
            $existing = $listRes->json('files.0.id');
            if (!empty($existing)) {
                return (string) $existing;
            }
        }

        $payload = [
            'name' => $name,
            'mimeType' => 'application/vnd.google-apps.folder',
        ];
        if ($parentId !== null && $parentId !== '') {
            $payload['parents'] = [$parentId];
        }

        $createRes = Http::timeout(20)
            ->withToken($accessToken)
            ->post('https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id', $payload);

        if (!$createRes->successful() || empty($createRes->json('id'))) {
            $err = $createRes->json('error.message') ?? $createRes->body();
            throw new \RuntimeException("Failed to create Google Drive folder '{$name}': {$err}");
        }

        return (string) $createRes->json('id');
    }

    /**
     * Read up to $length bytes reliably from a stream.
     */
    protected function readExactBytes($handle, int $length): string
    {
        $buffer = '';
        while (strlen($buffer) < $length && !feof($handle)) {
            $piece = fread($handle, $length - strlen($buffer));
            if ($piece === false || $piece === '') {
                break;
            }
            $buffer .= $piece;
        }
        return $buffer;
    }

    protected function detectMimeType(string $fileName): string
    {
        $lower = strtolower($fileName);
        if (str_ends_with($lower, '.gz')) {
            return 'application/gzip';
        }
        if (str_ends_with($lower, '.zip')) {
            return 'application/zip';
        }
        if (str_ends_with($lower, '.sql')) {
            return 'application/sql';
        }
        if (str_ends_with($lower, '.sqlite')) {
            return 'application/x-sqlite3';
        }
        return 'application/octet-stream';
    }

    protected function makeFileReadableByLink(string $accessToken, string $fileId): void
    {
        try {
            $url = "https://www.googleapis.com/drive/v3/files/{$fileId}/permissions?supportsAllDrives=true";
            $res = Http::timeout(20)
                ->withToken($accessToken)
                ->post($url, [
                    'role' => 'reader',
                    'type' => 'anyone',
                ]);

            if (!$res->successful()) {
                Log::warning("Google Drive public permission failed for file {$fileId}: " . $res->body());
            }
        } catch (\Throwable $e) {
            Log::warning("Google Drive public permission exception for file {$fileId}: " . $e->getMessage());
        }
    }

    protected function cleanupOldDriveBackups(string $accessToken, string $folderId, int $retentionDays): void
    {
        try {
            $cutoffIso = now()->subDays($retentionDays)->toRfc3339String();
            $safeFolderId = str_replace("'", "\\'", $folderId);
            $query = "'{$safeFolderId}' in parents and trashed = false and name contains 'database_backup_' and createdTime < '{$cutoffIso}'";

            $listRes = Http::timeout(20)
                ->withToken($accessToken)
                ->get('https://www.googleapis.com/drive/v3/files', [
                    'q' => $query,
                    'fields' => 'files(id,name)',
                    'supportsAllDrives' => 'true',
                    'includeItemsFromAllDrives' => 'true',
                    'pageSize' => 50,
                ]);

            if (!$listRes->successful()) {
                return;
            }

            foreach ((array) $listRes->json('files', []) as $oldFile) {
                $oldId = $oldFile['id'] ?? null;
                if ($oldId) {
                    Http::timeout(20)
                        ->withToken($accessToken)
                        ->delete("https://www.googleapis.com/drive/v3/files/{$oldId}?supportsAllDrives=true");
                }
            }
        } catch (\Throwable $e) {
            Log::warning("Google Drive old backup cleanup failed: " . $e->getMessage());
        }
    }
}
