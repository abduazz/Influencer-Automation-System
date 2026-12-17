<?php

namespace App\Services;

use App\Models\Integration;
use App\Models\Project;
use App\Models\Report;
use App\Models\User;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class DatabaseBackupService
{
    /**
     * Resolve a writable backup directory, falling back to a per-user directory in /tmp
     * if storage/backups is owned by a different OS user (e.g. root/www-data vs CLI user).
     */
    protected function resolveWritableBackupDir(): string
    {
        $primary = storage_path('backups');
        if (!is_dir($primary)) {
            @mkdir($primary, 0775, true);
        }
        if (is_dir($primary) && is_writable($primary)) {
            return $primary;
        }

        $uidSuffix = function_exists('posix_geteuid') ? (string) posix_geteuid() : preg_replace('/[^a-zA-Z0-9_-]/', '', get_current_user());
        $fallback = rtrim(sys_get_temp_dir(), DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR . 'ias_backups_' . ($uidSuffix ?: 'default');
        if (!is_dir($fallback)) {
            @mkdir($fallback, 0775, true);
        }
        if (is_dir($fallback) && is_writable($fallback)) {
            Log::warning("Backup directory {$primary} is not writable; using fallback directory {$fallback}");
            return $fallback;
        }

        throw new \RuntimeException("Нет прав на запись ни в {$primary}, ни в {$fallback}.");
    }

    /**
     * Create a clean database backup snapshot in storage/backups/ (or fallback /tmp dir)
     * Supports SQLite, MySQL, MariaDB, and PostgreSQL.
     */
    public function createBackup(): string
    {
        $backupDir = $this->resolveWritableBackupDir();

        $date = now()->format('Y-m-d_His');
        $connection = DB::connection();
        $driver = strtolower($connection->getDriverName());

        if ($driver === 'sqlite') {
            $destination = $this->backupSqliteDatabase($connection, $backupDir, $date);
        } elseif (in_array($driver, ['mysql', 'mariadb'])) {
            $destination = $this->backupMysqlDatabase($connection, $backupDir, $date);
        } elseif ($driver === 'pgsql') {
            $destination = $this->backupPgsqlDatabase($connection, $backupDir, $date);
        } else {
            $fileName = "database_backup_{$date}_{$driver}.sql";
            $destination = $backupDir . DIRECTORY_SEPARATOR . $fileName;
            $this->dumpPdoDatabase($connection, $destination);
        }

        if (!file_exists($destination) || filesize($destination) === 0) {
            throw new \RuntimeException("Не удалось создать файл резервной копии базы данных ({$destination})");
        }

        // Clean up backups older than 14 days to preserve disk space
        $this->cleanupOldBackups($backupDir, 14);

        return $destination;
    }

    /**
     * Backup SQLite database
     */
    protected function backupSqliteDatabase(ConnectionInterface $connection, string $backupDir, string $date): string
    {
        $fileName = "database_backup_{$date}.sqlite";
        $destination = $backupDir . DIRECTORY_SEPARATOR . $fileName;

        if (file_exists($destination)) {
            @unlink($destination);
        }

        // Candidate paths for SQLite database file
        $candidates = array_filter([
            $connection->getDatabaseName(),
            config('database.connections.sqlite.database'),
            database_path('database.sqlite'),
            storage_path('database.sqlite'),
            storage_path('database/database.sqlite'),
            base_path('database.sqlite'),
        ]);

        $resolvedSource = null;
        foreach ($candidates as $cand) {
            if (!empty($cand) && $cand !== ':memory:' && file_exists($cand)) {
                $resolvedSource = $cand;
                break;
            }
        }

        if ($resolvedSource) {
            // Try SQLite native VACUUM INTO for a consistent non-blocking snapshot
            try {
                $connection->statement("VACUUM INTO ?", [$destination]);
            } catch (\Throwable $e) {
                Log::warning("VACUUM INTO failed, falling back to copy: " . $e->getMessage());
                copy($resolvedSource, $destination);
            }

            if (!file_exists($destination) || filesize($destination) === 0) {
                copy($resolvedSource, $destination);
            }

            return $destination;
        }

        // If no physical sqlite file exists (e.g. in-memory or custom wrapper), export SQL dump
        Log::info("No physical SQLite file found, generating SQL dump snapshot...");
        $sqlFile = $backupDir . DIRECTORY_SEPARATOR . "database_backup_{$date}.sql";
        return $this->dumpPdoDatabase($connection, $sqlFile);
    }

    /**
     * Backup MySQL / MariaDB database
     */
    protected function backupMysqlDatabase(ConnectionInterface $connection, string $backupDir, string $date): string
    {
        $fileName = "database_backup_{$date}.sql";
        $destination = $backupDir . DIRECTORY_SEPARATOR . $fileName;

        if (file_exists($destination)) {
            @unlink($destination);
        }

        $config = $connection->getConfig();
        $host = $config['host'] ?? '127.0.0.1';
        $port = $config['port'] ?? '3306';
        $database = $config['database'] ?? '';
        $username = $config['username'] ?? '';
        $password = $config['password'] ?? '';

        // Check if mysqldump is available and executable
        $mysqldumpPath = $this->findBinary('mysqldump');
        if ($mysqldumpPath && !empty($database)) {
            try {
                $passArg = $password !== '' ? "-p" . escapeshellarg($password) : '';
                $cmd = sprintf(
                    "%s --host=%s --port=%s --user=%s %s %s > %s 2>/dev/null",
                    escapeshellcmd($mysqldumpPath),
                    escapeshellarg($host),
                    escapeshellarg((string) $port),
                    escapeshellarg($username),
                    $passArg,
                    escapeshellarg($database),
                    escapeshellarg($destination)
                );

                @exec($cmd, $output, $returnVar);
                if ($returnVar === 0 && file_exists($destination) && filesize($destination) > 0) {
                    return $destination;
                }
            } catch (\Throwable $e) {
                Log::warning("mysqldump execution failed, falling back to pure PHP PDO dumper: " . $e->getMessage());
            }
        }

        // Pure PHP PDO fallback (guaranteed on any environment without external tools)
        return $this->dumpPdoDatabase($connection, $destination);
    }

    /**
     * Backup PostgreSQL database
     */
    protected function backupPgsqlDatabase(ConnectionInterface $connection, string $backupDir, string $date): string
    {
        $fileName = "database_backup_{$date}.sql";
        $destination = $backupDir . DIRECTORY_SEPARATOR . $fileName;

        if (file_exists($destination)) {
            @unlink($destination);
        }

        $config = $connection->getConfig();
        $pgDumpPath = $this->findBinary('pg_dump');
        if ($pgDumpPath && !empty($config['database'])) {
            try {
                $host = $config['host'] ?? '127.0.0.1';
                $port = $config['port'] ?? '5432';
                $db = $config['database'];
                $user = $config['username'] ?? 'postgres';
                $pass = $config['password'] ?? '';

                $envPrefix = $pass !== '' ? "PGPASSWORD=" . escapeshellarg($pass) . " " : '';
                $cmd = sprintf(
                    "%s%s -h %s -p %s -U %s %s > %s 2>/dev/null",
                    $envPrefix,
                    escapeshellcmd($pgDumpPath),
                    escapeshellarg($host),
                    escapeshellarg((string) $port),
                    escapeshellarg($user),
                    escapeshellarg($db),
                    escapeshellarg($destination)
                );

                @exec($cmd, $output, $returnVar);
                if ($returnVar === 0 && file_exists($destination) && filesize($destination) > 0) {
                    return $destination;
                }
            } catch (\Throwable $e) {
                Log::warning("pg_dump execution failed, falling back to pure PHP PDO dumper: " . $e->getMessage());
            }
        }

        return $this->dumpPdoDatabase($connection, $destination);
    }

    /**
     * Find binary in system path
     */
    protected function findBinary(string $binary): ?string
    {
        if (!function_exists('exec')) {
            return null;
        }
        $out = @exec("command -v " . escapeshellarg($binary) . " 2>/dev/null");
        return (!empty($out) && file_exists(trim($out))) ? trim($out) : null;
    }

    /**
     * Universal database dumper written in pure PHP PDO.
     * Generates a clean .sql dump on any environment without requiring external binaries.
     */
    protected function dumpPdoDatabase(ConnectionInterface $connection, string $destination): string
    {
        /** @var \PDO $pdo */
        $pdo = $connection->getPdo();
        $driver = strtolower($connection->getDriverName());
        $dbName = (string) $connection->getDatabaseName();

        $handle = fopen($destination, 'w');
        if (!$handle) {
            throw new \RuntimeException("Cannot open file for writing: {$destination}");
        }

        $date = now()->format('Y-m-d H:i:s');
        fwrite($handle, "-- Influencer Automation System Database Backup\n");
        fwrite($handle, "-- DBMS: " . strtoupper($driver) . "\n");
        fwrite($handle, "-- Database: {$dbName}\n");
        fwrite($handle, "-- Generated: {$date}\n\n");

        if (in_array($driver, ['mysql', 'mariadb'])) {
            fwrite($handle, "SET FOREIGN_KEY_CHECKS=0;\n");
            fwrite($handle, "SET SQL_MODE=\"NO_AUTO_VALUE_ON_ZERO\";\n\n");
        }

        // Get list of tables
        $tables = [];
        if (in_array($driver, ['mysql', 'mariadb'])) {
            $stmt = $pdo->query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'");
            if ($stmt) {
                while ($row = $stmt->fetch(\PDO::FETCH_NUM)) {
                    $tables[] = $row[0];
                }
            }
        } elseif ($driver === 'sqlite') {
            $stmt = $pdo->query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
            if ($stmt) {
                while ($row = $stmt->fetch(\PDO::FETCH_NUM)) {
                    $tables[] = $row[0];
                }
            }
        } elseif ($driver === 'pgsql') {
            $stmt = $pdo->query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'");
            if ($stmt) {
                while ($row = $stmt->fetch(\PDO::FETCH_NUM)) {
                    $tables[] = $row[0];
                }
            }
        }

        foreach ($tables as $table) {
            fwrite($handle, "-- --------------------------------------------------------\n");
            fwrite($handle, "-- Structure for table `{$table}`\n");
            fwrite($handle, "-- --------------------------------------------------------\n");
            fwrite($handle, "DROP TABLE IF EXISTS `{$table}`;\n");

            if (in_array($driver, ['mysql', 'mariadb'])) {
                $createStmt = $pdo->query("SHOW CREATE TABLE `{$table}`");
                if ($createStmt) {
                    $createRow = $createStmt->fetch(\PDO::FETCH_ASSOC);
                    $createSql = $createRow['Create Table'] ?? null;
                    if ($createSql) {
                        fwrite($handle, $createSql . ";\n\n");
                    }
                }
            } elseif ($driver === 'sqlite') {
                $createStmt = $pdo->query("SELECT sql FROM sqlite_master WHERE type='table' AND name=" . $pdo->quote($table));
                if ($createStmt) {
                    $createRow = $createStmt->fetch(\PDO::FETCH_ASSOC);
                    if (!empty($createRow['sql'])) {
                        fwrite($handle, $createRow['sql'] . ";\n\n");
                    }
                }
            }

            // Dump data
            $countStmt = $pdo->query("SELECT COUNT(*) FROM `{$table}`");
            $count = $countStmt ? (int) $countStmt->fetchColumn() : 0;
            if ($count === 0) {
                fwrite($handle, "-- (Table is empty)\n\n");
                continue;
            }

            fwrite($handle, "-- Data for table `{$table}` ({$count} rows)\n");
            $selectStmt = $pdo->query("SELECT * FROM `{$table}`");
            if ($selectStmt) {
                $batch = [];
                $batchSize = 100;
                $columns = null;

                while ($row = $selectStmt->fetch(\PDO::FETCH_ASSOC)) {
                    if ($columns === null) {
                        $columns = array_map(fn($col) => "`{$col}`", array_keys($row));
                    }

                    $escaped = array_map(function ($val) use ($pdo) {
                        if ($val === null) {
                            return 'NULL';
                        }
                        return $pdo->quote((string) $val);
                    }, $row);

                    $batch[] = "(" . implode(", ", $escaped) . ")";

                    if (count($batch) >= $batchSize) {
                        $insertSql = "INSERT INTO `{$table}` (" . implode(", ", $columns) . ") VALUES\n" . implode(",\n", $batch) . ";\n";
                        fwrite($handle, $insertSql);
                        $batch = [];
                    }
                }

                if (!empty($batch)) {
                    $insertSql = "INSERT INTO `{$table}` (" . implode(", ", $columns) . ") VALUES\n" . implode(",\n", $batch) . ";\n";
                    fwrite($handle, $insertSql);
                }
            }
            fwrite($handle, "\n");
        }

        if (in_array($driver, ['mysql', 'mariadb'])) {
            fwrite($handle, "SET FOREIGN_KEY_CHECKS=1;\n");
        }

        fclose($handle);
        return $destination;
    }

    /**
     * Safe maximum part size for Telegram Bot API sendDocument (hard limit is 50 MB).
     */
    protected const TELEGRAM_MAX_PART_BYTES = 45 * 1024 * 1024;

    /**
     * Stream-compress a backup file with gzip (.gz) without loading it into RAM.
     * Returns the .gz file path, or the original file path if zlib is unavailable.
     */
    protected function compressBackupFile(string $sourcePath): string
    {
        if (str_ends_with(strtolower($sourcePath), '.gz') || !function_exists('gzopen')) {
            return $sourcePath;
        }

        $gzPath = $sourcePath . '.gz';
        if (file_exists($gzPath)) {
            @unlink($gzPath);
        }

        $in = @fopen($sourcePath, 'rb');
        if (!$in) {
            throw new \RuntimeException("Cannot open backup file for compression: {$sourcePath}");
        }

        $out = @gzopen($gzPath, 'wb6');
        if (!$out) {
            fclose($in);
            throw new \RuntimeException("Cannot create gzip backup archive: {$gzPath}");
        }

        try {
            while (!feof($in)) {
                $chunk = fread($in, 1024 * 1024); // 1 MB chunks
                if ($chunk === false) {
                    throw new \RuntimeException("Failed reading backup file during compression: {$sourcePath}");
                }
                if ($chunk !== '') {
                    gzwrite($out, $chunk);
                }
            }
        } finally {
            fclose($in);
            gzclose($out);
        }

        if (!file_exists($gzPath) || filesize($gzPath) === 0) {
            @unlink($gzPath);
            throw new \RuntimeException("Compressed backup archive is empty: {$gzPath}");
        }

        return $gzPath;
    }

    /**
     * Split a file into <= maxBytes parts if it exceeds Telegram Bot API's upload limit.
     * Returns ['parts' => string[], 'temp_files' => string[]].
     */
    protected function splitFileIfNeeded(string $filePath, int $maxBytes = self::TELEGRAM_MAX_PART_BYTES): array
    {
        $fileSize = filesize($filePath);
        if ($fileSize === false || $fileSize <= $maxBytes) {
            return [
                'parts' => [$filePath],
                'temp_files' => [],
            ];
        }

        $in = @fopen($filePath, 'rb');
        if (!$in) {
            throw new \RuntimeException("Cannot open backup file for splitting: {$filePath}");
        }

        $parts = [];
        $partIndex = 1;

        try {
            while (!feof($in)) {
                $partPath = sprintf('%s.part%02d', $filePath, $partIndex);
                $out = @fopen($partPath, 'wb');
                if (!$out) {
                    throw new \RuntimeException("Cannot create backup part file: {$partPath}");
                }

                $written = 0;
                try {
                    while ($written < $maxBytes && !feof($in)) {
                        $toRead = min(1024 * 1024, $maxBytes - $written);
                        $buf = fread($in, $toRead);
                        if ($buf === false) {
                            throw new \RuntimeException("Failed reading backup file while splitting: {$filePath}");
                        }
                        if ($buf === '') {
                            break;
                        }
                        fwrite($out, $buf);
                        $written += strlen($buf);
                    }
                } finally {
                    fclose($out);
                }

                if ($written > 0) {
                    $parts[] = $partPath;
                    $partIndex++;
                } else {
                    @unlink($partPath);
                }
            }
        } catch (\Throwable $e) {
            foreach ($parts as $p) {
                @unlink($p);
            }
            throw $e;
        } finally {
            fclose($in);
        }

        return [
            'parts' => $parts,
            'temp_files' => $parts,
        ];
    }

    /**
     * Format bytes into human-readable KB / MB string.
     */
    protected function formatBytes(int $bytes): string
    {
        if ($bytes >= 1024 * 1024) {
            return round($bytes / (1024 * 1024), 2) . ' MB';
        }
        return round($bytes / 1024, 2) . ' KB';
    }

    /**
     * Upload a single document file to Telegram via streaming (without loading full file into RAM).
     * Handles supergroup migration, topic fallback, and HTML fallback.
     *
     * @return array{success: bool, body: string, status: int, chat_id: string, thread_id: ?int}
     */
    protected function uploadDocumentToTelegram(string $token, string $filePath, string $fileName, array $params): array
    {
        $sendAttempt = function (array $attemptParams) use ($token, $filePath, $fileName) {
            $stream = @fopen($filePath, 'rb');
            if (!$stream) {
                throw new \RuntimeException("Cannot open file for Telegram upload: {$filePath}");
            }
            try {
                return Http::timeout(120)
                    ->attach('document', $stream, $fileName)
                    ->post("https://api.telegram.org/bot{$token}/sendDocument", $attemptParams);
            } finally {
                if (is_resource($stream)) {
                    fclose($stream);
                }
            }
        };

        $response = $sendAttempt($params);
        $body = $response->body();
        $resData = json_decode($body, true);

        // Handle migration if group upgraded to supergroup
        if (isset($resData['parameters']['migrate_to_chat_id'])) {
            $newChatId = (string) $resData['parameters']['migrate_to_chat_id'];
            Log::info("Telegram backup group upgraded to supergroup. Migrating chat ID from {$params['chat_id']} to {$newChatId}");
            $params['chat_id'] = $newChatId;
            $response = $sendAttempt($params);
            $body = $response->body();
        }

        // Do not retry 413 Request Entity Too Large without thread_id — file size itself is rejected
        $isTooLarge = $response->status() === 413 || str_contains(strtolower($body), 'entity too large');

        // Fallback 1: If topic/thread failed (and not a file size error), retry without thread_id
        if (!$response->successful() && !$isTooLarge && !empty($params['message_thread_id'])) {
            Log::warning("Telegram backup to thread {$params['message_thread_id']} failed ({$body}), retrying without message_thread_id...");
            unset($params['message_thread_id']);
            $response = $sendAttempt($params);
            $body = $response->body();
        }

        // Fallback 2: If HTML parse error, strip tags and send plain caption
        if (!$response->successful() && str_contains(strtolower($body), 'can\'t parse entities')) {
            Log::warning("Telegram backup caption HTML failed, retrying plain text...");
            $params['caption'] = strip_tags((string) ($params['caption'] ?? ''));
            unset($params['parse_mode']);
            $response = $sendAttempt($params);
            $body = $response->body();
        }

        return [
            'success' => $response->successful(),
            'body' => $body,
            'status' => $response->status(),
            'chat_id' => (string) $params['chat_id'],
            'thread_id' => isset($params['message_thread_id']) ? (int) $params['message_thread_id'] : null,
        ];
    }

    /**
     * Send a formatted HTML text message (with optional inline link button) to the backup Telegram topic.
     *
     * @return array{success: bool, body: string, status: int, chat_id: string, thread_id: ?int}
     */
    protected function sendTextMessageToTelegram(
        string $token,
        string $chatId,
        ?string $threadId,
        string $htmlText,
        ?array $replyMarkup = null
    ): array {
        $params = [
            'chat_id' => $chatId,
            'text' => $htmlText,
            'parse_mode' => 'HTML',
            'disable_web_page_preview' => true,
        ];
        if (!empty($threadId)) {
            $params['message_thread_id'] = (int) $threadId;
        }
        if (!empty($replyMarkup)) {
            $params['reply_markup'] = json_encode($replyMarkup, JSON_UNESCAPED_UNICODE);
        }

        $response = Http::timeout(30)->post("https://api.telegram.org/bot{$token}/sendMessage", $params);
        $body = $response->body();
        $resData = json_decode($body, true);

        if (isset($resData['parameters']['migrate_to_chat_id'])) {
            $params['chat_id'] = (string) $resData['parameters']['migrate_to_chat_id'];
            $response = Http::timeout(30)->post("https://api.telegram.org/bot{$token}/sendMessage", $params);
            $body = $response->body();
        }

        if (!$response->successful() && !empty($params['message_thread_id'])) {
            Log::warning("Telegram backup message to thread {$params['message_thread_id']} failed ({$body}), retrying without message_thread_id...");
            unset($params['message_thread_id']);
            $response = Http::timeout(30)->post("https://api.telegram.org/bot{$token}/sendMessage", $params);
            $body = $response->body();
        }

        if (!$response->successful() && str_contains(strtolower($body), 'can\'t parse entities')) {
            $params['text'] = strip_tags($htmlText);
            unset($params['parse_mode']);
            $response = Http::timeout(30)->post("https://api.telegram.org/bot{$token}/sendMessage", $params);
            $body = $response->body();
        }

        return [
            'success' => $response->successful(),
            'body' => $body,
            'status' => $response->status(),
            'chat_id' => (string) $params['chat_id'],
            'thread_id' => isset($params['message_thread_id']) ? (int) $params['message_thread_id'] : null,
        ];
    }

    /**
     * Send a lightweight text alert to the backup Telegram topic if uploading fails
     * so broken backups are never silently missed.
     */
    protected function sendFailureAlertToTelegram(string $token, string $chatId, ?string $threadId, string $errorText): void
    {
        try {
            $safeError = htmlspecialchars(mb_substr($errorText, 0, 600), ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
            $dateStr = now()->format('d.m.Y H:i:s');
            $text = "⚠️ <b>Ошибка резервного копирования БД</b>\n\n"
                . "📅 <b>Дата:</b> {$dateStr}\n"
                . "❌ <b>Причина:</b> <code>{$safeError}</code>\n\n"
                . "<i>Локальная копия сохранена на сервере в storage/backups/.</i>";

            $this->sendTextMessageToTelegram($token, $chatId, $threadId, $text);
        } catch (\Throwable $e) {
            Log::warning("Failed to send Telegram backup failure alert: " . $e->getMessage());
        }
    }

    /**
     * Upload backup to Google Drive (if configured) and send the link to Telegram topic #597.
     * Falls back to compressed .gz (auto-split <=45 MB) direct Telegram upload if Drive is not configured or fails.
     */
    public function sendToTelegram(?string $filePath = null): array
    {
        $tempFiles = [];
        $token = config('services.telegram.bot_token');
        $chatId = (string) config('services.telegram.backup_chat_id', '-1004424306910');
        $threadId = config('services.telegram.backup_thread_id', '597');

        try {
            if (!$filePath || !file_exists($filePath)) {
                $filePath = $this->createBackup();
            }

            if (empty($token)) {
                return [
                    'success' => false,
                    'error' => 'TELEGRAM_BOT_TOKEN не настроен в .env',
                ];
            }

            $originalSizeBytes = (int) filesize($filePath);
            $uploadSourcePath = $this->compressBackupFile($filePath);
            if ($uploadSourcePath !== $filePath) {
                $tempFiles[] = $uploadSourcePath;
            }

            $compressedSizeBytes = (int) filesize($uploadSourcePath);
            $archiveName = basename($uploadSourcePath);
            $sizeKb = round($compressedSizeBytes / 1024, 2);
            $dateStr = now()->format('d.m.Y H:i:s');
            $driverName = strtoupper(DB::connection()->getDriverName());

            $projectsCount = Project::count();
            $integrationsCount = Integration::count();
            $reportsCount = Report::count();
            $usersCount = User::count();

            $sizeLabel = ($uploadSourcePath !== $filePath)
                ? $this->formatBytes($compressedSizeBytes) . " (сжато из " . $this->formatBytes($originalSizeBytes) . ")"
                : $this->formatBytes($originalSizeBytes);

            // Primary path: upload archive to Google Drive and post the link into the Telegram topic
            $driveService = new GoogleDriveBackupService();
            if ($driveService->isConfigured()) {
                try {
                    $driveRes = $driveService->uploadFile($uploadSourcePath, $archiveName);
                    $driveUrl = $driveRes['web_view_link'];
                    $safeDriveUrl = htmlspecialchars($driveUrl, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
                    $safeArchiveName = htmlspecialchars($archiveName, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');

                    $messageText = "📦 <b>Резервная копия базы данных (Google Drive)</b>\n\n"
                        . "📅 <b>Дата:</b> {$dateStr}\n"
                        . "🗄️ <b>СУБД:</b> {$driverName}\n"
                        . "💾 <b>Размер:</b> {$sizeLabel}\n"
                        . "📁 <b>Файл:</b> <code>{$safeArchiveName}</code>\n"
                        . "☁️ <b>Ссылка:</b> <a href=\"{$safeDriveUrl}\">Открыть в Google Drive</a>\n\n"
                        . "📊 <b>Статистика данных:</b>\n"
                        . "• Проектов: {$projectsCount}\n"
                        . "• Интеграций: {$integrationsCount}\n"
                        . "• Отчетов: {$reportsCount}\n"
                        . "• Пользователей: {$usersCount}\n\n"
                        . "✅ <i>Архив успешно загружен на Google Drive.</i>";

                    $replyMarkup = [
                        'inline_keyboard' => [
                            [
                                ['text' => '☁️ Открыть бэкап в Google Drive', 'url' => $driveUrl],
                            ],
                        ],
                    ];

                    $msgRes = $this->sendTextMessageToTelegram($token, $chatId, $threadId ? (string) $threadId : null, $messageText, $replyMarkup);

                    if ($msgRes['success']) {
                        Log::info("Database backup {$archiveName} uploaded to Google Drive ({$driveUrl}) and link sent to Telegram chat {$msgRes['chat_id']}");
                        return [
                            'success' => true,
                            'storage' => 'google_drive',
                            'file' => $archiveName,
                            'drive_file_id' => $driveRes['file_id'],
                            'drive_url' => $driveUrl,
                            'download_url' => $driveRes['download_link'],
                            'size_kb' => $sizeKb,
                            'original_size_kb' => round($originalSizeBytes / 1024, 2),
                            'chat_id' => $msgRes['chat_id'],
                            'thread_id' => $msgRes['thread_id'],
                            'message' => 'Резервная копия загружена на Google Drive и ссылка отправлена в Telegram!',
                        ];
                    }

                    $errMsg = "Google Drive upload succeeded ({$driveUrl}), but Telegram link message failed (HTTP {$msgRes['status']}): {$msgRes['body']}";
                    Log::error($errMsg);
                    return [
                        'success' => false,
                        'storage' => 'google_drive',
                        'drive_url' => $driveUrl,
                        'error' => $errMsg,
                    ];
                } catch (\Throwable $driveEx) {
                    Log::error("Google Drive backup upload failed, falling back to direct Telegram upload: " . $driveEx->getMessage());
                    $this->sendFailureAlertToTelegram(
                        $token,
                        $chatId,
                        $threadId ? (string) $threadId : null,
                        "Google Drive недоступен ({$driveEx->getMessage()}). Отправляю архив резервно напрямую в Telegram..."
                    );
                }
            }

            // Fallback / default path (when Google Drive is not configured or temporarily unavailable):
            // upload compressed .gz directly to Telegram (auto-split <=45 MB if needed)
            $splitResult = $this->splitFileIfNeeded($uploadSourcePath, self::TELEGRAM_MAX_PART_BYTES);
            $parts = $splitResult['parts'];
            $tempFiles = array_merge($tempFiles, $splitResult['temp_files']);

            $totalParts = count($parts);
            $sentFiles = [];
            $finalChatId = $chatId;
            $finalThreadId = !empty($threadId) ? (int) $threadId : null;

            foreach ($parts as $idx => $partPath) {
                $partNumber = $idx + 1;
                $partName = basename($partPath);
                $partSizeLabel = $this->formatBytes((int) filesize($partPath));

                if ($totalParts === 1) {
                    $caption = "📦 <b>Резервная копия базы данных</b>\n\n"
                        . "📅 <b>Дата:</b> {$dateStr}\n"
                        . "🗄️ <b>СУБД:</b> {$driverName}\n"
                        . "💾 <b>Размер:</b> {$sizeLabel}\n"
                        . "📁 <b>Файл:</b> <code>{$partName}</code>\n\n"
                        . "📊 <b>Статистика данных:</b>\n"
                        . "• Проектов: {$projectsCount}\n"
                        . "• Интеграций: {$integrationsCount}\n"
                        . "• Отчетов: {$reportsCount}\n"
                        . "• Пользователей: {$usersCount}\n\n"
                        . "✅ <i>База данных успешно сохранена в архив.</i>";
                } elseif ($partNumber === 1) {
                    $caption = "📦 <b>Резервная копия базы данных (Часть 1 из {$totalParts})</b>\n\n"
                        . "📅 <b>Дата:</b> {$dateStr}\n"
                        . "🗄️ <b>СУБД:</b> {$driverName}\n"
                        . "💾 <b>Общий размер:</b> {$sizeLabel}\n"
                        . "📁 <b>Архив:</b> <code>{$archiveName}</code>\n\n"
                        . "📊 <b>Статистика данных:</b>\n"
                        . "• Проектов: {$projectsCount}\n"
                        . "• Интеграций: {$integrationsCount}\n"
                        . "• Отчетов: {$reportsCount}\n"
                        . "• Пользователей: {$usersCount}\n\n"
                        . "ℹ️ <i>Восстановление:</i> <code>cat {$archiveName}.part* | gunzip &gt; restore.sql</code>";
                } else {
                    $caption = "📦 <b>Резервная копия БД — Часть {$partNumber} из {$totalParts}</b>\n"
                        . "📁 <code>{$partName}</code> ({$partSizeLabel})";
                }

                $params = [
                    'chat_id' => $finalChatId,
                    'caption' => $caption,
                    'parse_mode' => 'HTML',
                ];
                if ($finalThreadId !== null) {
                    $params['message_thread_id'] = $finalThreadId;
                }

                $uploadRes = $this->uploadDocumentToTelegram($token, $partPath, $partName, $params);
                $finalChatId = $uploadRes['chat_id'];
                $finalThreadId = $uploadRes['thread_id'];

                if (!$uploadRes['success']) {
                    $errMsg = "Telegram API error (part {$partNumber}/{$totalParts}, HTTP {$uploadRes['status']}): {$uploadRes['body']}";
                    Log::error("Failed to send database backup to Telegram: {$errMsg}");
                    $this->sendFailureAlertToTelegram($token, $finalChatId, $finalThreadId ? (string) $finalThreadId : null, $errMsg);

                    return [
                        'success' => false,
                        'error' => $errMsg,
                    ];
                }

                $sentFiles[] = $partName;
            }

            Log::info("Database backup {$archiveName} ({$totalParts} part(s)) successfully sent to Telegram chat {$finalChatId}");
            return [
                'success' => true,
                'storage' => 'telegram',
                'file' => $archiveName,
                'files' => $sentFiles,
                'parts' => $totalParts,
                'size_kb' => $sizeKb,
                'original_size_kb' => round($originalSizeBytes / 1024, 2),
                'chat_id' => $finalChatId,
                'thread_id' => $finalThreadId,
                'message' => $totalParts > 1
                    ? "Резервная копия успешно отправлена в Telegram ({$totalParts} части)!"
                    : 'Резервная копия успешно отправлена в Telegram!',
            ];
        } catch (\Throwable $e) {
            Log::error("DatabaseBackupService exception: " . $e->getMessage());
            if (!empty($token)) {
                $this->sendFailureAlertToTelegram($token, $chatId, $threadId ? (string) $threadId : null, $e->getMessage());
            }
            return [
                'success' => false,
                'error' => $e->getMessage(),
            ];
        } finally {
            foreach (array_unique($tempFiles) as $tmp) {
                if ($tmp && $tmp !== $filePath && file_exists($tmp)) {
                    @unlink($tmp);
                }
            }
        }
    }

    /**
     * Clean up older backup snapshots to preserve disk space
     */
    protected function cleanupOldBackups(string $backupDir, int $keepDays = 14): void
    {
        try {
            $files = File::files($backupDir);
            $cutoff = now()->subDays($keepDays)->getTimestamp();

            foreach ($files as $file) {
                $name = $file->getFilename();
                if ((str_starts_with($name, 'database_backup_') || str_starts_with($name, 'pre_deploy_')) && $file->getMTime() < $cutoff) {
                    @unlink($file->getRealPath());
                }
            }
        } catch (\Throwable $e) {
            Log::warning("Failed to clean up old backups: " . $e->getMessage());
        }
    }
}
