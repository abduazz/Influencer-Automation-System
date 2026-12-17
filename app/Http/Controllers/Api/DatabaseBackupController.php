<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\DatabaseBackupService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class DatabaseBackupController extends Controller
{
    protected DatabaseBackupService $backupService;

    public function __construct(DatabaseBackupService $backupService)
    {
        $this->backupService = $backupService;
    }

    protected function requireSuperAdmin(Request $request): void
    {
        $actor = app(\App\Services\AuthService::class)->resolveUserFromRequest($request);
        if (!$actor || !$actor->isSuperAdmin()) {
            abort(403, 'Только Супер-администратор может управлять резервными копиями базы данных.');
        }
    }

    /**
     * Download the database backup directly as a .sqlite file
     */
    public function download(Request $request): BinaryFileResponse|JsonResponse
    {
        $this->requireSuperAdmin($request);

        try {
            $filePath = $this->backupService->createBackup();
            $fileName = basename($filePath);

            \App\Services\ActivityLogger::backup('DOWNLOAD', "Скачана резервная копия базы данных: {$fileName}", [
                'file_name' => $fileName,
                'file_size' => file_exists($filePath) ? filesize($filePath) : 0,
            ]);

            $mimeType = 'application/octet-stream';
            if (str_ends_with($fileName, '.sqlite')) {
                $mimeType = 'application/x-sqlite3';
            } elseif (str_ends_with($fileName, '.sql')) {
                $mimeType = 'application/sql';
            }

            return response()->download($filePath, $fileName, [
                'Content-Type' => $mimeType,
                'Content-Disposition' => "attachment; filename=\"{$fileName}\"",
            ]);
        } catch (\Throwable $e) {
            \App\Services\ActivityLogger::backup('DOWNLOAD_FAILED', "Ошибка при скачивании бэкапа: " . $e->getMessage(), [], 'error');

            return response()->json([
                'success' => false,
                'message' => 'Не удалось создать резервную копию: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Manually trigger sending the database backup to Telegram topic #597
     */
    public function sendToTelegram(Request $request): JsonResponse
    {
        $this->requireSuperAdmin($request);

        $result = $this->backupService->sendToTelegram();

        if ($result['success']) {
            $driveUrl = $result['drive_url'] ?? null;
            \App\Services\ActivityLogger::backup(
                'TELEGRAM_SENT',
                $driveUrl
                    ? "Резервная копия БД загружена на Google Drive и ссылка отправлена в Telegram (тема #597)"
                    : "Резервная копия базы данных успешно отправлена в Telegram (тема #597)",
                [
                    'file_name' => $result['file'] ?? $result['file_name'] ?? '',
                    'storage' => $result['storage'] ?? 'telegram',
                    'drive_url' => $driveUrl,
                ]
            );

            return response()->json([
                'success' => true,
                'message' => $result['message'] ?? 'Резервная копия успешно отправлена в Telegram!',
                'data' => $result,
            ]);
        }

        \App\Services\ActivityLogger::backup('TELEGRAM_FAILED', "Ошибка при отправке бэкапа в Telegram: " . ($result['error'] ?? 'Unknown error'), [], 'error');

        return response()->json([
            'success' => false,
            'message' => $result['error'] ?? 'Не удалось отправить файл в Telegram',
        ], 500);
    }
}
