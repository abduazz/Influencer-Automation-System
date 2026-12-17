<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Artisan::command('test:sheets', function () {
    $report = \App\Models\Report::with('project')->latest()->first();
    if (!$report) {
        $this->error("No reports found in the database. Please create a report first.");
        return;
    }
    $this->info("Appending report ID: {$report->id} to Google Sheets...");
    $result = \App\Services\GoogleSheetsService::appendReport($report);
    if ($result) {
        $this->info("Success!");
    } else {
        $this->error("Failed! Check logs.");
    }
});

Artisan::command('reports:sync {--start-id= : Start from this report ID} {--end-id= : End at this report ID} {--id= : Sync a specific report ID} {--to=all : Destination: all, telegram, sheets} {--chat-id= : Override target Telegram Chat ID} {--lang=uz : Language for the Telegram notification (ru/uz/en)}', function () {
    $startId = $this->option('start-id');
    $endId = $this->option('end-id');
    $id = $this->option('id');
    $to = $this->option('to') ?: 'all';
    $chatIdOverride = $this->option('chat-id');
    $lang = $this->option('lang') ?: 'uz';

    if (!in_array($to, ['all', 'telegram', 'sheets'])) {
        $this->error("Invalid destination: {$to}. Allowed values: all, telegram, sheets.");
        return;
    }

    // 1. Temporarily override the telegram report chat ID in config if provided
    if ($chatIdOverride) {
        config(['services.telegram.reports_chat_id' => $chatIdOverride]);
        $this->info("Overriding TELEGRAM_REPORTS_CHAT_ID config to: " . $chatIdOverride);
    } else {
        $this->info("Using configured TELEGRAM_REPORTS_CHAT_ID: " . config('services.telegram.reports_chat_id'));
    }

    // 2. Query reports
    $query = \App\Models\Report::with('project');

    if ($id) {
        $query->where('id', $id);
    } else {
        if ($startId) {
            $query->where('id', '>=', $startId);
        }
        if ($endId) {
            $query->where('id', '<=', $endId);
        }
        
        // If neither startId, endId, nor id is specified, sync only UN-sent reports
        if (!$startId && !$endId) {
            if ($to === 'telegram') {
                $query->where('telegram_sent', false);
            } elseif ($to === 'sheets') {
                $query->where('sheets_sent', false);
            } else {
                $query->where(function ($q) {
                    $q->where('telegram_sent', false)
                      ->orWhere('sheets_sent', false);
                });
            }
        }
    }

    $reports = $query->orderBy('id', 'asc')->get();

    if ($reports->isEmpty()) {
        $this->info("No reports found matching the criteria.");
        return;
    }

    $this->info("Found " . $reports->count() . " report(s) to sync to {$to}. Starting...");

    foreach ($reports as $report) {
        $this->comment("----------------------------------------");
        $this->comment("Syncing Report ID: {$report->id} (Date: {$report->date?->format('Y-m-d')}, Amount: {$report->total_amount})...");

        // A. Telegram
        if (($to === 'all' || $to === 'telegram') && (!$report->telegram_sent || $id || $startId)) {
            $this->comment("  -> Sending to Telegram...");
            $tgSuccess = \App\Services\TelegramService::sendReportNotification(
                $report,
                $report->receipt,
                $lang,
                null
            );
            if ($tgSuccess) {
                $report->update(['telegram_sent' => true]);
                $this->info("  [Telegram] Success!");
            } else {
                $this->error("  [Telegram] Failed! Check logs.");
            }
            // Avoid Telegram rate limits
            usleep(500000); // 0.5s pause
        }

        // B. Google Sheets
        if (($to === 'all' || $to === 'sheets') && (!$report->sheets_sent || $id || $startId)) {
            $this->comment("  -> Appending to Google Sheets...");
            $sheetsSuccess = \App\Services\GoogleSheetsService::appendReport($report);
            if ($sheetsSuccess) {
                $report->update(['sheets_sent' => true]);
                $this->info("  [Google Sheets] Success!");
            } else {
                $this->error("  [Google Sheets] Failed! Check logs.");
            }
        }
    }

    $this->info("----------------------------------------");
    $this->info("Done! Sync completed.");
})->purpose('Sync/resend reports to Telegram group and/or Google Sheets');

Artisan::command('integrations:recalculate-dates', function () {
    $integrations = \App\Models\Integration::all();
    $count = 0;

    foreach ($integrations as $integration) {
        $cleanName = strtolower(trim(str_replace(['@', '#'], '', $integration->blogger_name)));

        // Get matching reports
        $reports = \App\Models\Report::all()->filter(function ($rep) use ($integration, $cleanName) {
            if (!$rep->channel_blogger) return false;
            $repBlogger = strtolower(trim(str_replace(['@', '#'], '', $rep->channel_blogger)));
            if ($repBlogger !== $cleanName) return false;
            if ($rep->platform && strtolower($rep->platform) !== strtolower($integration->platform)) return false;

            // Check project match (direct or in slotsConfig)
            if ((string)$rep->project_id === (string)$integration->project_id) return true;
            if (!empty($rep->slots_config) && is_array($rep->slots_config)) {
                foreach ($rep->slots_config as $slot) {
                    if (isset($slot['projectId']) && (string)$slot['projectId'] === (string)$integration->project_id) {
                        return true;
                    }
                }
            }
            return false;
        });

        // Get matching bulk purchases
        $bulkPurchases = \App\Models\BulkPurchase::all()->filter(function ($bp) use ($integration, $cleanName) {
            $bpBlogger = strtolower(trim(str_replace(['@', '#'], '', $bp->blogger_name)));
            if ($bpBlogger !== $cleanName) return false;
            if (strtolower($bp->platform) !== strtolower($integration->platform)) return false;
            return true;
        });

        $dates = [];

        foreach ($reports as $r) {
            if ($r->date) {
                $dates[] = \Carbon\Carbon::parse($r->date);
            }
        }

        foreach ($bulkPurchases as $bp) {
            if ($bp->purchase_date) {
                $dates[] = \Carbon\Carbon::parse($bp->purchase_date);
            }
        }

        if ($integration->start_date) {
            $dates[] = \Carbon\Carbon::parse($integration->start_date);
        }

        if (empty($dates)) continue;

        $minDate = $dates[0]->copy();
        $maxDate = $dates[0]->copy();

        foreach ($dates as $d) {
            if ($d->lt($minDate)) $minDate = $d->copy();
            if ($d->gt($maxDate)) $maxDate = $d->copy();
        }

        $newStart = $minDate->format('Y-m-d');
        $newEnd = $maxDate->copy()->addDays(14)->format('Y-m-d');

        $currentStart = $integration->start_date ? $integration->start_date->format('Y-m-d') : null;
        $currentEnd = $integration->end_date ? $integration->end_date->format('Y-m-d') : null;

        if ($newStart !== $currentStart || $newEnd !== $currentEnd) {
            $integration->update([
                'start_date' => $newStart,
                'end_date' => $newEnd,
            ]);
            $this->info("Updated Integration ID {$integration->id} ({$integration->blogger_name}): start={$newStart}, end={$newEnd}");
            $count++;
        }
    }

    $this->info("Recalculation complete. Updated {$count} integration(s).");
})->purpose('Recalculate and sync integration start and end dates based on all associated reports and bulk purchases');

Artisan::command('bloggers:sync-subscribers {--dry-run : Only preview updates without saving}', function () {
    $dryRun = $this->option('dry-run');
    $apiService = app(\App\Services\InstagramApiService::class);

    $integrations = \App\Models\Integration::whereNotNull('blogger_name')->get();
    $uniqueBloggers = [];

    foreach ($integrations as $item) {
        $clean = strtolower(trim(ltrim($item->blogger_name, '@#')));
        $plat = strtolower(trim((string) ($item->platform ?? 'Instagram')));
        $groupKey = "{$plat}|{$clean}";
        if ($clean && !isset($uniqueBloggers[$groupKey])) {
            $uniqueBloggers[$groupKey] = $item;
        }
    }

    $this->info("Found " . count($uniqueBloggers) . " unique blogger(s) to sync.");

    $synced = 0;
    $today = now()->format('Y-m-d');

    foreach ($uniqueBloggers as $groupKey => $sample) {
        [$platKey, $cleanName] = explode('|', $groupKey, 2);
        $platform = $sample->platform ?? 'Instagram';
        if (strtolower($platform) === 'telegram') {
            $target = $sample->blogger_page_link ?: $sample->blogger_name;
        } else {
            $target = $sample->blogger_page_link ?: $sample->blogger_name;
        }

        $result = $apiService->fetchSubscriberCount($platform, $target ?? '', $sample->subscribers_count);

        if (!$result['success']) {
            $this->warn("Skipped @{$cleanName} ({$platform}): " . ($result['error'] ?? 'API error'));
            continue;
        }

        $count = (int) $result['count'];
        $this->info("✓ @{$cleanName} ({$platform}): {$count} subscribers (source: {$result['source']})");

        if (!$dryRun) {
            $deals = $integrations->filter(fn($i) =>
                strtolower(trim(ltrim($i->blogger_name, '@#'))) === $cleanName &&
                strtolower(trim((string) ($i->platform ?? 'Instagram'))) === $platKey
            );
            foreach ($deals as $deal) {
                $history = $deal->subscribers_history ?? [];
                if (empty($history)) {
                    $history = \App\Services\InstagramApiService::generateInitialHistory($count, $result['source']);
                } else {
                    $found = false;
                    foreach ($history as &$entry) {
                        if (isset($entry['date']) && $entry['date'] === $today) {
                            $entry['count'] = $count;
                            $entry['source'] = $result['source'];
                            $found = true;
                            break;
                        }
                    }
                    unset($entry);
                    if (!$found) {
                        $history[] = [
                            'date' => $today,
                            'count' => $count,
                            'source' => $result['source']
                        ];
                    }
                }
                usort($history, fn($a, $b) => strcmp($a['date'] ?? '', $b['date'] ?? ''));

                $deal->update([
                    'subscribers_count' => $count,
                    'subscribers_updated_at' => now(),
                    'subscribers_history' => $history,
                ]);
            }
        }
        $synced++;
    }

    $this->info("Finished syncing subscribers for {$synced} blogger(s)." . ($dryRun ? ' (DRY RUN)' : ''));
})->purpose('Sync blogger follower counts from Instagram/Telegram API twice monthly')
  ->twiceMonthly(1, 15, '03:00');

Artisan::command('integrations:sync-reports {--id= : Specific integration ID to sync}', function () {
    // 1. Fix any 100% paid reports where paid_amount was recorded as less than total_amount
    $reportsToFix = \App\Models\Report::where('slots_count', '>', 0)
        ->whereColumn('paid_slots_count', '>=', 'slots_count')
        ->where(function ($q) {
            $q->whereColumn('paid_amount', '<', 'total_amount')
              ->orWhere('paid_amount', '<=', 0);
        })
        ->get();

    foreach ($reportsToFix as $rep) {
        $rep->update(['paid_amount' => $rep->total_amount]);
        $this->info("Updated Report #{$rep->id} ({$rep->channel_blogger}): paid_amount fixed to {$rep->total_amount}");
    }

    // 2. Merge duplicate integrations for the same blogger, project & platform
    $allDeals = \App\Models\Integration::all();
    $grouped = [];
    foreach ($allDeals as $int) {
        if (empty($int->blogger_name) || empty($int->project_id)) continue;
        $norm = preg_replace('/[@#\s_\-\.]+/', '', strtolower(trim($int->blogger_name)));
        $plat = strtolower(trim((string) ($int->platform ?? '')));
        $key = "{$int->project_id}_{$plat}_{$norm}";
        $grouped[$key][] = $int;
    }
    foreach ($grouped as $key => $dealList) {
        if (count($dealList) <= 1) continue;
        usort($dealList, function ($a, $b) {
            $aDate = $a->start_date ? $a->start_date->format('Y-m-d') : '9999-99-99';
            $bDate = $b->start_date ? $b->start_date->format('Y-m-d') : '9999-99-99';
            $cmp = strcmp($aDate, $bDate);
            return $cmp !== 0 ? $cmp : ($a->id - $b->id);
        });
        $primary = array_shift($dealList);
        foreach ($dealList as $dup) {
            $this->comment("Merging duplicate integration #{$dup->id} into primary #{$primary->id}...");
            $primarySub = \App\Models\BloggerSubmission::where('integration_id', $primary->id)->first();
            $dupSub = \App\Models\BloggerSubmission::where('integration_id', $dup->id)->first();
            if ($dupSub) {
                if (!$primarySub) {
                    $dupSub->update(['integration_id' => $primary->id]);
                } else {
                    $mergedData = array_merge($primarySub->data ?? [], $dupSub->data ?? []);
                    $primarySub->update(['data' => $mergedData]);
                    $dupSub->delete();
                }
            }
            if (!\App\Models\BloggerRequisite::where('integration_id', $primary->id)->exists()) {
                \App\Models\BloggerRequisite::where('integration_id', $dup->id)->update(['integration_id' => $primary->id]);
            } else {
                \App\Models\BloggerRequisite::where('integration_id', $dup->id)->delete();
            }
            \App\Models\ChatMessage::where('integration_id', $dup->id)->update(['integration_id' => $primary->id]);
            $dup->delete();
        }
        $primary->refresh();
        $primary->syncWithReports();
    }

    $id = $this->option('id');
    $query = \App\Models\Integration::query();
    if ($id) {
        $query->where('id', $id);
    }
    $integrations = $query->get();

    $this->info("Found {$integrations->count()} integration(s) to check and sync.");

    $syncedCount = 0;
    foreach ($integrations as $integration) {
        $synced = $integration->syncWithReports();
        if ($synced) {
            $syncedCount++;
            $this->comment("Synced Integration #{$integration->id} ({$integration->blogger_name}): Slots={$integration->slots_count}, Paid={$integration->paid_amount} UZS");
        }
    }

    $this->info("Completed! {$syncedCount} integration(s) updated from actual reports.");
})->purpose('Recalculate and sync integrations financials and slots from reports');

Artisan::command('integrations:repair-from-reports {--dry-run : Preview missing integrations and fixes without saving}', function () {
    $dryRun = (bool) $this->option('dry-run');
    $reports = \App\Models\Report::with('project')
        ->where(function ($q) {
            $q->whereNull('payment_type')
              ->orWhere('payment_type', '!=', 'other');
        })
        ->orderBy('date', 'asc')
        ->orderBy('id', 'asc')
        ->get();

    $existingIntegrations = \App\Models\Integration::all();
    $createdCount = 0;
    $createdKeys = [];

    foreach ($reports as $report) {
        $cleanBloggerName = trim(str_replace(['@', '#'], '', (string) $report->channel_blogger));
        $normBloggerName = \App\Models\Integration::normalizeBloggerName($cleanBloggerName);
        if ($cleanBloggerName === '' || $normBloggerName === '') {
            continue;
        }

        $projectGroups = [];
        if (!empty($report->slots_config) && is_array($report->slots_config)) {
            foreach ($report->slots_config as $slot) {
                $pId = !empty($slot['projectId']) ? (string) $slot['projectId'] : null;
                if ($pId !== null) {
                    if (!isset($projectGroups[$pId])) {
                        $projectGroups[$pId] = [
                            'slots_count' => 0,
                            'slots_config' => [],
                        ];
                    }
                    $projectGroups[$pId]['slots_count']++;
                    $projectGroups[$pId]['slots_config'][] = $slot;
                }
            }
        }

        if (empty($projectGroups) && $report->project_id) {
            $projectGroups[(string) $report->project_id] = [
                'slots_count' => (int) ($report->slots_count ?? 1),
                'slots_config' => is_array($report->slots_config) ? $report->slots_config : [],
            ];
        }

        foreach ($projectGroups as $targetProjectId => $group) {
            $dedupKey = "{$targetProjectId}_{$normBloggerName}";
            $matched = $existingIntegrations->first(function ($int) use ($targetProjectId, $cleanBloggerName) {
                return (string) $int->project_id === (string) $targetProjectId
                    && \App\Models\Integration::bloggerNamesMatch($int->blogger_name, $cleanBloggerName);
            });

            if ($matched || isset($createdKeys[$dedupKey])) {
                continue;
            }

            $groupSlotsCount = max(1, (int) $group['slots_count']);
            if ($report->payment_type === 'full') {
                $groupPaidSlotsCount = $groupSlotsCount;
            } elseif ($report->payment_type === 'remaining') {
                $groupPaidSlotsCount = $groupSlotsCount;
            } else {
                $groupPaidSlotsCount = ($report->slots_count > 0)
                    ? (int) round(($groupSlotsCount / $report->slots_count) * $report->paid_slots_count)
                    : (int) ($report->paid_slots_count ?? 0);
            }

            $projName = $report->project?->name ?? "Project #{$targetProjectId}";

            if ($dryRun) {
                $this->warn("[DRY-RUN] Report #{$report->id} ({$cleanBloggerName}) in {$projName} has no integration -> will create a new integration and cabinet.");
                $createdKeys[$dedupKey] = true;
                $createdCount++;
                continue;
            }

            $token = \App\Models\Integration::generateCabinetToken($cleanBloggerName);
            $startDate = $report->date ? \Carbon\Carbon::parse($report->date) : now();
            $endDate = $startDate->copy()->addDays(14);

            $newIntegration = \App\Models\Integration::create([
                'project_id' => $targetProjectId,
                'blogger_name' => $cleanBloggerName,
                'blogger_page_link' => $report->blogger_page_link,
                'start_date' => $startDate,
                'end_date' => $endDate,
                'platform' => $report->platform ?: 'Instagram',
                'referral_link' => $report->destination,
                'price_per_slot' => $report->price_per_slot ?? 0,
                'slots_count' => $groupSlotsCount,
                'paid_slots_count' => $groupPaidSlotsCount,
                'status' => 'active',
                'kanban_stage' => 'paid_in_progress',
                'blogger_cabinet_token' => $token,
                'slots_config' => $group['slots_config'],
                'created_by' => $report->created_by,
            ]);
            $newIntegration->syncWithReports();
            $existingIntegrations->push($newIntegration);
            $createdKeys[$dedupKey] = true;
            $createdCount++;

            $this->info("Created Integration #{$newIntegration->id} for {$cleanBloggerName} in {$projName} (token: {$newIntegration->blogger_cabinet_token}).");
        }
    }

    $restoredCount = 0;
    foreach (\App\Models\Integration::all() as $integration) {
        if (!$dryRun) {
            $integration->syncWithReports();
            $integration->refresh();
        }

        $totalSlots = (int) ($integration->slots_count ?? 0);
        if ($totalSlots <= 0 && is_array($integration->slots_config)) {
            $totalSlots = count($integration->slots_config);
        }
        $sub = $integration->submissions()->first();
        if ($totalSlots <= 0 || !$sub || !is_array($sub->data)) {
            continue;
        }

        $allFilled = true;
        for ($i = 1; $i <= $totalSlots; $i++) {
            $val = $sub->data["slot_{$i}"] ?? null;
            if (!is_string($val) || trim($val) === '') {
                $allFilled = false;
                break;
            }
        }

        $prePaymentStages = array_values(array_unique(array_merge(
            ['backlog', 'wishlist', 'negotiation', 'requisites_pending', 'ready_for_payment'],
            \App\Models\KanbanColumn::getPaymentReadyStageIds()
        )));
        $isPrePaymentStage = in_array((string) $integration->kanban_stage, $prePaymentStages, true);

        if ($allFilled && !$isPrePaymentStage && $integration->status !== 'paused' && ($integration->kanban_stage !== 'completed' || $integration->status !== 'completed')) {
            if ($dryRun) {
                $this->warn("[DRY-RUN] Integration #{$integration->id} ({$integration->blogger_name}, proj #{$integration->project_id}) has all {$totalSlots} slots filled -> will restore status to completed.");
            } else {
                $integration->update([
                    'kanban_stage' => 'completed',
                    'status' => 'completed',
                ]);
                $this->info("Restored Integration #{$integration->id} ({$integration->blogger_name}) to completed.");
            }
            $restoredCount++;
        }
    }

    $this->info(($dryRun ? '[DRY-RUN] ' : '') . "Done! Created missing integrations: {$createdCount}, restored completed status: {$restoredCount}.");
})->purpose('Create missing project integrations from existing reports and restore completed statuses without touching Telegram/Sheets');

Artisan::command('db:backup {--telegram : Send backup to Telegram topic #597} {--local-only : Only create local backup}', function () {
    \Illuminate\Support\Facades\Log::info("[BACKUP] Starting database backup execution...");
    $service = new \App\Services\DatabaseBackupService();
    $this->info("Creating database backup snapshot...");
    $file = $service->createBackup();
    $this->info("Backup saved locally to: {$file}");

    if ($this->option('telegram') || !$this->option('local-only')) {
        $this->info("Uploading backup to Telegram topic #597...");
        $res = $service->sendToTelegram($file);
        if ($res['success']) {
            $storage = $res['storage'] ?? 'telegram';
            $driveUrl = $res['drive_url'] ?? null;
            $this->info("Backup successfully delivered ({$storage}): " . $res['file'] . ($driveUrl ? " -> {$driveUrl}" : ''));
            \App\Services\ActivityLogger::backup('TELEGRAM_SENT', $driveUrl
                ? "Резервная копия БД загружена на Google Drive и ссылка отправлена в Telegram (тема #597)"
                : "Резервная копия базы данных успешно отправлена в Telegram (тема #597)", [
                'file_name' => $res['file'] ?? basename($file),
                'storage' => $storage,
                'drive_url' => $driveUrl,
                'source' => 'scheduler',
            ]);
        } else {
            $err = $res['error'] ?? 'Unknown error';
            $this->error("Failed to send backup to Telegram: " . $err);
            \App\Services\ActivityLogger::backup('TELEGRAM_FAILED', "Ошибка при отправке бэкапа в Telegram: " . $err, [
                'source' => 'scheduler',
            ], 'error');
        }
    }
})->purpose('Create database backup snapshot and upload to Google Drive / Telegram topic #597')
  ->dailyAt('03:00')
  ->timezone(config('app.timezone', 'Asia/Tashkent'));

Artisan::command('gdrive:auth {--client-id= : Google OAuth Client ID} {--client-secret= : Google OAuth Client Secret} {--redirect-uri=http://localhost : OAuth Redirect URI}', function () {
    $clientId = trim((string) ($this->option('client-id') ?: config('services.google.drive.client_id') ?: $this->ask('Введите GOOGLE_DRIVE_CLIENT_ID')));
    $clientSecret = trim((string) ($this->option('client-secret') ?: config('services.google.drive.client_secret') ?: $this->secret('Введите GOOGLE_DRIVE_CLIENT_SECRET')));
    $redirectUri = trim((string) ($this->option('redirect-uri') ?: 'http://localhost'));

    if ($clientId === '' || $clientSecret === '') {
        $this->error('GOOGLE_DRIVE_CLIENT_ID и GOOGLE_DRIVE_CLIENT_SECRET обязательны.');
        return 1;
    }

    $authUrl = \App\Services\GoogleDriveBackupService::buildAuthorizationUrl($clientId, $redirectUri);

    $this->newLine();
    $this->info('1. Откройте эту ссылку в браузере (под вашим Google-аккаунтом на 1 TB) и разрешите доступ:');
    $this->line($authUrl);
    $this->newLine();
    $this->comment('2. После подтверждения браузер перенаправит на http://localhost/?code=... (страница может не открыться — это нормально).');
    $this->comment('   Скопируйте ВСЮ ссылку из адресной строки браузера (или только значение параметра code) и вставьте ниже:');

    $rawInput = trim((string) $this->ask('Вставьте URL или code'));
    if ($rawInput === '') {
        $this->error('Код авторизации не указан.');
        return 1;
    }

    $code = $rawInput;
    if (str_contains($rawInput, 'code=')) {
        $parsedQuery = parse_url($rawInput, PHP_URL_QUERY);
        parse_str((string) $parsedQuery, $qParams);
        if (!empty($qParams['code'])) {
            $code = (string) $qParams['code'];
        }
    }

    try {
        $tokenData = \App\Services\GoogleDriveBackupService::exchangeAuthorizationCode($clientId, $clientSecret, $code, $redirectUri);
        $refreshToken = $tokenData['refresh_token'] ?? null;

        if (empty($refreshToken)) {
            $this->error('Google не вернул refresh_token. Убедитесь, что вы ранее не выдавали доступ этому приложению (или отзовите его в myaccount.google.com/permissions и повторите).');
            return 1;
        }

        $this->newLine();
        $this->info('✅ Успешно! Добавьте эти строки в .env на сервере:');
        $this->line("GOOGLE_DRIVE_CLIENT_ID={$clientId}");
        $this->line("GOOGLE_DRIVE_CLIENT_SECRET={$clientSecret}");
        $this->line("GOOGLE_DRIVE_REFRESH_TOKEN={$refreshToken}");
        $this->line('GOOGLE_DRIVE_FOLDER_ID=<ID_папки_из_URL_Google_Drive>');
        $this->newLine();
        return 0;
    } catch (\Throwable $e) {
        $this->error('Ошибка обмена кода: ' . $e->getMessage());
        return 1;
    }
})->purpose('One-time OAuth 2.0 helper to obtain GOOGLE_DRIVE_REFRESH_TOKEN for Google Drive DB backups');

Artisan::command('telegram:setup-webhook {--url= : Explicit webhook URL override} {--force : Re-register even if already pointing to the same URL}', function () {
    $token = config('services.telegram.bot_token');
    if (empty($token)) {
        $this->warn('TELEGRAM_BOT_TOKEN is not configured. Skipping webhook setup.');
        return;
    }

    $targetUrl = \App\Services\TelegramService::resolveExpectedWebhookUrl($this->option('url'));
    if (empty($targetUrl)) {
        $this->warn('APP_URL / TELEGRAM_WEBHOOK_URL is local or unset. Skipping webhook registration (polling fallback remains active).');
        return;
    }

    $info = \App\Services\TelegramService::getWebhookInfo();
    $currentUrl = (string) ($info['result']['url'] ?? '');
    $lastError = (string) ($info['result']['last_error_message'] ?? '');

    if (!$this->option('force') && !empty($info['ok']) && $currentUrl === $targetUrl && $lastError === '') {
        $this->info("Telegram webhook already active: {$targetUrl}");
        return;
    }

    $res = \App\Services\TelegramService::setWebhook($targetUrl);
    if (!empty($res['ok'])) {
        $this->info("Telegram webhook set to: {$targetUrl}");
    } else {
        $this->error('Failed to set Telegram webhook: ' . ($res['description'] ?? 'Unknown error'));
    }
})->purpose('Register the Telegram Bot API webhook URL in production');






