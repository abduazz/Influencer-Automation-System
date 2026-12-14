<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\BloggerSubmissionController;
use App\Http\Controllers\Api\BootstrapController;
use App\Http\Controllers\Api\IntegrationController;
use App\Http\Controllers\Api\KanbanColumnController;
use App\Http\Controllers\Api\MediaController;
use App\Http\Controllers\Api\OneTimePaymentController;
use App\Http\Controllers\Api\OtherPaymentOrderController;
use App\Http\Controllers\Api\ProjectController;
use App\Http\Controllers\Api\ReportController;
use App\Http\Controllers\Api\SubdomainController;
use App\Http\Controllers\Api\TelegramChatController;
use App\Http\Controllers\Api\TelegramGatewayController;
use App\Http\Controllers\Api\UserController;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Artisan;

Route::get('/auth/me', [AuthController::class, 'me']);
Route::post('/auth/local-login', [AuthController::class, 'localLogin']);
Route::post('/auth/migrate-legacy', [AuthController::class, 'migrateLegacy']);
Route::post('/auth/logout', [AuthController::class, 'logout']);
Route::get('/auth/sessions', [AuthController::class, 'listSessions']);
Route::delete('/auth/sessions/{sessionId}', [AuthController::class, 'revokeSessionById']);
Route::post('/auth/telegram/request-code', [AuthController::class, 'telegramRequestCode']);
Route::get('/auth/telegram/otp-status/{token}', [AuthController::class, 'telegramOtpStatus']);
Route::post('/auth/telegram/verify-code', [AuthController::class, 'telegramVerifyCode']);
Route::post('/auth/telegram/webapp', [AuthController::class, 'telegramWebApp']);

Route::get('/bootstrap', [BootstrapController::class, 'index']);
Route::get('/allowed-users', [UserController::class, 'index']);
Route::post('/allowed-users', [UserController::class, 'store']);
Route::put('/allowed-users/{user}', [UserController::class, 'update']);
Route::post('/allowed-users/{user}/reset-telegram', [UserController::class, 'resetTelegram']);
Route::delete('/allowed-users/{user}', [UserController::class, 'destroy']);

Route::get('/subdomains', [SubdomainController::class, 'index']);
Route::post('/subdomains', [SubdomainController::class, 'store']);
Route::put('/subdomains/{subdomain}', [SubdomainController::class, 'update']);
Route::delete('/subdomains/{subdomain}', [SubdomainController::class, 'destroy']);
Route::post('/subdomains/move-project', [SubdomainController::class, 'moveProject']);

Route::get('/projects', [ProjectController::class, 'index']);
Route::post('/projects', [ProjectController::class, 'store']);
Route::put('/projects/{project}', [ProjectController::class, 'update']);
Route::delete('/projects/{project}', [ProjectController::class, 'destroy']);

Route::get('/integrations', [IntegrationController::class, 'index']);
Route::post('/integrations', [IntegrationController::class, 'store']);
Route::put('/integrations/{integration}', [IntegrationController::class, 'update']);
Route::delete('/integrations/{integration}', [IntegrationController::class, 'destroy']);
Route::post('/integrations/{integration}/refresh-subscribers', [IntegrationController::class, 'refreshSubscribers']);
Route::post('/integrations/{integration}/reset-subscribers-history', [IntegrationController::class, 'resetSubscribersHistory']);
Route::post('/integrations/{integration}/subscribers-history', [IntegrationController::class, 'addSubscriberHistory']);
Route::post('/integrations/{integration}/sync-reports', [IntegrationController::class, 'syncReports']);
Route::post('/integrations/{integration}/pay', [IntegrationController::class, 'pay']);
Route::put('/integrations/{integration}/slots/{slotNumber}/schedule', [IntegrationController::class, 'updateSlotSchedule']);
Route::get('/integrations/{integration}/messages', [TelegramChatController::class, 'getMessages']);
Route::post('/integrations/{integration}/messages', [TelegramChatController::class, 'sendMessage']);
Route::put('/integrations/{integration}/messages/{message}', [TelegramChatController::class, 'updateMessage']);
Route::delete('/integrations/{integration}/messages/{message}', [TelegramChatController::class, 'deleteMessage']);
Route::put('/integrations/{integration}/chat-settings', [TelegramChatController::class, 'updateChatSettings']);
Route::get('/integrations/{integration}/chat-redirect', [TelegramChatController::class, 'redirectToTelegram']);

Route::post('/telegram/webhook', [TelegramChatController::class, 'handleWebhook']);
Route::get('/telegram/webhook-status', [TelegramChatController::class, 'getWebhookStatus']);
Route::post('/telegram/setup-webhook', [TelegramChatController::class, 'setupWebhook']);

Route::get('/telegram-gateway/status', [TelegramGatewayController::class, 'getStatus']);
Route::post('/telegram-gateway/qr', [TelegramGatewayController::class, 'startQr']);
Route::post('/telegram-gateway/logout', [TelegramGatewayController::class, 'logout']);
Route::post('/telegram-gateway/restart', [TelegramGatewayController::class, 'restart']);
Route::post('/telegram-gateway/send/{integration}', [TelegramGatewayController::class, 'send']);
Route::post('/telegram-gateway/webhook', [TelegramGatewayController::class, 'webhook']);

Route::get('/kanban-columns', [KanbanColumnController::class, 'index']);
Route::post('/kanban-columns', [KanbanColumnController::class, 'sync']);
Route::post('/kanban-columns/clear-stage', [KanbanColumnController::class, 'clearStage']);

Route::get('/reports', [ReportController::class, 'index']);
Route::post('/reports', [ReportController::class, 'store']);
Route::put('/reports/{report}', [ReportController::class, 'update']);
Route::delete('/reports/{report}', [ReportController::class, 'destroy']);

Route::get('/blogger-submissions', [BloggerSubmissionController::class, 'index']);
Route::post('/blogger-submissions', [BloggerSubmissionController::class, 'store']);
Route::delete('/blogger-submissions/{id}', [BloggerSubmissionController::class, 'destroy']);

Route::get('/blogger-requisites', [IntegrationController::class, 'getRequisites']);
Route::post('/blogger-requisites', [IntegrationController::class, 'saveRequisites']);

Route::get('/one-time-payments', [OneTimePaymentController::class, 'index']);
Route::post('/one-time-payments', [OneTimePaymentController::class, 'store']);
Route::put('/one-time-payments/{oneTimePayment}', [OneTimePaymentController::class, 'updateStatus']);
Route::delete('/one-time-payments/{oneTimePayment}', [OneTimePaymentController::class, 'destroy']);

Route::get('/other-payment-orders', [OtherPaymentOrderController::class, 'index']);
Route::post('/other-payment-orders', [OtherPaymentOrderController::class, 'store']);
Route::post('/other-payment-orders/{otherPaymentOrder}/pay', [OtherPaymentOrderController::class, 'pay']);
Route::put('/other-payment-orders/{otherPaymentOrder}', [OtherPaymentOrderController::class, 'update']);
Route::delete('/other-payment-orders/{otherPaymentOrder}', [OtherPaymentOrderController::class, 'destroy']);

Route::get('/media/reports/{report}/slots/{slot}', [MediaController::class, 'reportSlot'])
    ->whereNumber('slot')
    ->name('api.media.report-slot');
Route::get('/media/reports/{report}/{index}', [MediaController::class, 'reportReceipt'])
    ->whereNumber('index')
    ->name('api.media.report-receipt');
Route::get('/media/submissions/{submission}/{slot}', [MediaController::class, 'submissionSlot'])
    ->name('api.media.submission-slot');
Route::get('/media/requisites/{requisite}/{side}', [MediaController::class, 'requisiteScan'])
    ->whereIn('side', ['front', 'back'])
    ->name('api.media.requisite-scan');
Route::get('/media/integrations/{integration}/requisites/{side}', [MediaController::class, 'integrationRequisiteScan'])
    ->whereIn('side', ['front', 'back'])
    ->name('api.media.integration-requisite-scan');
Route::get('/media/integrations/{integration}/slots/{slot}', [MediaController::class, 'integrationSlot'])
    ->whereNumber('slot')
    ->name('api.media.integration-slot');
Route::get('/media/integrations/{integration}/pending-receipt', [MediaController::class, 'integrationPendingReceipt'])
    ->name('api.media.integration-pending-receipt');
Route::get('/media/other-payment-orders/{order}/receipt', [MediaController::class, 'otherOrderReceipt'])
    ->name('api.media.other-order-receipt');



Route::get('/database/backup/download', [\App\Http\Controllers\Api\DatabaseBackupController::class, 'download']);
Route::post('/database/backup/telegram', [\App\Http\Controllers\Api\DatabaseBackupController::class, 'sendToTelegram']);

Route::get('/shorten-url', function (\Illuminate\Http\Request $request) {
    $url = $request->query('url');
    if (!$url) {
        return response()->json(['error' => 'URL is required'], 400);
    }
    
    try {
        $response = \Illuminate\Support\Facades\Http::timeout(5)->get('https://clck.ru/--', [
            'url' => $url
        ]);
        if ($response->successful()) {
            return response()->json(['short_url' => trim($response->body())]);
        }
    } catch (\Exception $e) {
    }
    
    try {
        $response = \Illuminate\Support\Facades\Http::timeout(5)->get('http://tinyurl.com/api-create.php', [
            'url' => $url
        ]);
        if ($response->successful()) {
            return response()->json(['short_url' => trim($response->body())]);
        }
    } catch (\Exception $e) {
    }

    return response()->json(['short_url' => $url]);
});

Route::get('/clear-server-cache', function (\Illuminate\Http\Request $request) {
    if (app()->environment('production')) {
        $secret = $request->header('X-Secret-Key') ?: $request->query('key');
        if (empty($secret) || $secret !== config('app.key')) {
            return response()->json(['error' => 'Unauthorized. Secret key required in production.'], 403);
        }
    }

    try {
        \Illuminate\Support\Facades\Artisan::call('optimize:clear');
        \Illuminate\Support\Facades\Artisan::call('migrate', ['--force' => true]);
        \Illuminate\Support\Facades\Artisan::call('integrations:sync-reports');
        return response()->json([
            'success' => true,
            'message' => 'Cache cleared, migrations run, and integrations synced successfully!'
        ]);
    } catch (\Throwable $e) {
        return response()->json([
            'success' => false,
            'message' => $e->getMessage()
        ], 500);
    }
});

Route::get('/debug-telegram', function () {
    $chatId = config('services.telegram.chat_id');
    $subChatId = config('services.telegram.submissions_chat_id');
    $token = config('services.telegram.bot_token');
    return response()->json([
        'chat_id' => $chatId,
        'submissions_chat_id' => $subChatId ?: '(not set, using chat_id fallback)',
        'has_token' => !empty($token),
        'token_prefix' => $token ? substr($token, 0, 8) . '...' : 'MISSING',
    ]);
});

Route::get('/reset-database-prod-secure', function (\Illuminate\Http\Request $request) {
    // Strictly forbidden in production to prevent catastrophic data loss
    if (app()->environment('production') || !app()->environment('local')) {
        return response()->json([
            'success' => false,
            'message' => 'Action disabled in non-local environment for safety.'
        ], 403);
    }

    try {
        // Drop all tables
        \Illuminate\Support\Facades\Artisan::call('db:wipe', ['--force' => true]);
        // Run all migrations fresh
        \Illuminate\Support\Facades\Artisan::call('migrate', ['--force' => true]);
        // Seed default users
        \Illuminate\Support\Facades\Artisan::call('db:seed', ['--force' => true]);
        
        return response()->json([
            'success' => true,
            'message' => 'Database wiped, migrated and seeded successfully!'
        ]);
    } catch (\Throwable $e) {
        return response()->json([
            'success' => false,
            'message' => $e->getMessage()
        ], 500);
    }
});


