<?php

namespace App\Http\Controllers\Api;

use App\Enums\UserRole;
use App\Http\Controllers\Controller;
use App\Models\OneTimePayment;
use App\Models\OtherPaymentOrder;
use App\Models\Report;
use App\Models\User;
use App\Services\ActivityLogger;
use App\Services\AuthService;
use App\Services\TelegramService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;

class OtherPaymentOrderController extends Controller
{
    public function getItemsArray(?Request $request = null): array
    {
        if (!Schema::hasTable('other_payment_orders')) {
            return [];
        }

        $request = $request ?? request();
        $authUser = app(AuthService::class)->resolveUserFromRequest($request);
        $allowedProjectIds = null;
        if ($authUser && $authUser->role->value !== 'super_admin' && !empty($authUser->allowed_projects)) {
            $allowedProjectIds = array_map('strval', $authUser->allowed_projects);
        }

        return OtherPaymentOrder::with('project')
            ->select([
                'id',
                'project_id',
                'one_time_payment_id',
                'recipient',
                'card_or_requisites',
                'purpose',
                'amount',
                'commission',
                'desired_date',
                'priority',
                'comments',
                DB::raw("CASE WHEN receipt LIKE 'data:%' THEN '" . MediaController::DATA_URI_PLACEHOLDER . "' ELSE receipt END as receipt"),
                'status',
                'created_by',
                'paid_by',
                'paid_at',
                'report_id',
                'created_at',
                'updated_at',
            ])
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->get()
            ->filter(function (OtherPaymentOrder $order) use ($allowedProjectIds) {
                if ($allowedProjectIds === null || $order->project_id === null) {
                    return true;
                }
                return in_array((string) $order->project_id, $allowedProjectIds, true);
            })
            ->map(fn (OtherPaymentOrder $order) => $this->formatItem($order))
            ->values()
            ->all();
    }

    public function index(Request $request)
    {
        return response()->json($this->getItemsArray($request));
    }

    public function store(Request $request)
    {
        if ($request->input('projectId') === '') {
            $request->merge(['projectId' => null]);
        }
        if ($request->input('oneTimePaymentId') === '') {
            $request->merge(['oneTimePaymentId' => null]);
        }
        if ($request->input('desiredDate') === '') {
            $request->merge(['desiredDate' => null]);
        }

        $validated = $request->validate([
            'recipient' => 'required|string|max:255',
            'cardOrRequisites' => 'required|string|max:2000',
            'purpose' => 'required|string|max:2000',
            'amount' => 'required|numeric|gt:0',
            'projectId' => 'nullable|exists:projects,id',
            'oneTimePaymentId' => 'nullable|exists:one_time_payments,id',
            'desiredDate' => 'nullable|date',
            'priority' => 'nullable|string|in:normal,urgent',
            'comments' => 'nullable|string|max:2000',
            'lang' => 'nullable|string|in:ru,uz,en',
        ], [
            'amount.gt' => 'Сумма должна быть больше нуля.',
        ]);

        $authUser = app(AuthService::class)->resolveUserFromRequest($request);
        $createdBy = $authUser ? ($authUser->name ?: $authUser->email) : ($request->input('createdBy') ?: null);

        if (!empty($validated['oneTimePaymentId'])) {
            $sourceOtp = OneTimePayment::find($validated['oneTimePaymentId']);
            if ($sourceOtp && !empty($sourceOtp->created_by)) {
                $createdBy = $sourceOtp->created_by;
            }
        }

        $order = OtherPaymentOrder::create([
            'project_id' => $validated['projectId'] ?? null,
            'one_time_payment_id' => $validated['oneTimePaymentId'] ?? null,
            'recipient' => trim($validated['recipient']),
            'card_or_requisites' => trim($validated['cardOrRequisites']),
            'purpose' => trim($validated['purpose']),
            'amount' => round((float) $validated['amount'], 2),
            'desired_date' => $validated['desiredDate'] ?? null,
            'priority' => $validated['priority'] ?? 'normal',
            'comments' => isset($validated['comments']) ? trim((string) $validated['comments']) : null,
            'status' => 'pending',
            'created_by' => $createdBy,
        ]);

        if (!empty($validated['oneTimePaymentId'])) {
            OneTimePayment::where('id', $validated['oneTimePaymentId'])
                ->where('status', 'new')
                ->update(['status' => 'ordered']);
        }

        $order->load('project');

        try {
            TelegramService::sendOtherPaymentOrderNotification($order, 'created', $validated['lang'] ?? 'ru');
        } catch (\Throwable $e) {
            Log::warning('Failed to send other payment order Telegram notification: ' . $e->getMessage());
        }

        ActivityLogger::report('OTHER_PAYMENT_ORDER_CREATED', "Создан заказ прочего платежа #OP-{$order->id} ({$order->recipient}, {$order->amount} UZS)", [
            'order_id' => $order->id,
            'project_id' => $order->project_id,
            'amount' => $order->amount,
        ]);

        return response()->json($this->formatItem($order), 201);
    }

    public function update(Request $request, OtherPaymentOrder $otherPaymentOrder)
    {
        if ($request->input('projectId') === '') {
            $request->merge(['projectId' => null]);
        }
        if ($request->input('desiredDate') === '') {
            $request->merge(['desiredDate' => null]);
        }

        $validated = $request->validate([
            'recipient' => 'sometimes|required|string|max:255',
            'cardOrRequisites' => 'sometimes|required|string|max:2000',
            'purpose' => 'sometimes|required|string|max:2000',
            'amount' => 'sometimes|required|numeric|gt:0',
            'projectId' => 'nullable|exists:projects,id',
            'desiredDate' => 'nullable|date',
            'priority' => 'nullable|string|in:normal,urgent',
            'comments' => 'nullable|string|max:2000',
            'status' => 'nullable|string|in:pending,approved,paid,rejected',
            'reportId' => 'nullable|exists:reports,id',
            'lang' => 'nullable|string|in:ru,uz,en',
        ]);

        $authUser = app(AuthService::class)->resolveUserFromRequest($request);
        if (!$authUser) {
            return response()->json(['message' => 'Требуется авторизация.'], 401);
        }
        $actorName = $authUser->name ?: $authUser->email;

        $previousStatus = (string) ($otherPaymentOrder->status ?? 'pending');
        $newStatus = (array_key_exists('status', $validated) && $validated['status'])
            ? (string) $validated['status']
            : null;
        $isStatusChange = $newStatus !== null && $newStatus !== $previousStatus;

        $detailFields = ['recipient', 'cardOrRequisites', 'purpose', 'amount', 'projectId', 'desiredDate', 'priority', 'comments'];
        $hasDetailUpdates = false;
        foreach ($detailFields as $field) {
            if (array_key_exists($field, $validated)) {
                $hasDetailUpdates = true;
                break;
            }
        }

        if ($isStatusChange) {
            if ($previousStatus === 'paid') {
                if (!$this->isSuperAdmin($authUser)) {
                    return response()->json([
                        'message' => 'Только Super Admin может вернуть оплаченный заказ в ожидание.',
                    ], 403);
                }
                if ($newStatus !== 'pending') {
                    return response()->json([
                        'message' => 'Оплаченный заказ можно только вернуть в ожидание.',
                    ], 422);
                }
            } elseif (!$this->canManagePaymentStatus($authUser)) {
                return response()->json([
                    'message' => 'Только финансист или Super Admin может менять статус заказа.',
                ], 403);
            }
        }

        if ($hasDetailUpdates) {
            if ($previousStatus === 'paid') {
                return response()->json([
                    'message' => 'Нельзя редактировать оплаченный заказ. Сначала верните его в ожидание (доступно только Super Admin).',
                ], 422);
            }
            if ($previousStatus === 'rejected' && !$isStatusChange) {
                return response()->json([
                    'message' => 'Нельзя редактировать отклонённый заказ. Сначала верните его в ожидание.',
                ], 422);
            }
            if (!$this->canEditOrDeleteActiveOrder($authUser, $otherPaymentOrder)) {
                return response()->json([
                    'message' => 'Вы можете редактировать только собственные заказы.',
                ], 403);
            }
        }

        $previousAmount = (float) ($otherPaymentOrder->amount ?? 0);
        $previousRecipient = (string) ($otherPaymentOrder->recipient ?? '');
        $previousCard = (string) ($otherPaymentOrder->card_or_requisites ?? '');
        $previousPurpose = (string) ($otherPaymentOrder->purpose ?? '');
        $previousProjectId = $otherPaymentOrder->project_id;
        $previousDesiredDate = $otherPaymentOrder->desired_date
            ? (is_string($otherPaymentOrder->desired_date) ? substr($otherPaymentOrder->desired_date, 0, 10) : $otherPaymentOrder->desired_date->format('Y-m-d'))
            : null;
        $previousPriority = (string) ($otherPaymentOrder->priority ?? 'normal');
        $previousComments = (string) ($otherPaymentOrder->comments ?? '');
        $updates = [];

        if (array_key_exists('recipient', $validated)) {
            $updates['recipient'] = trim($validated['recipient']);
        }
        if (array_key_exists('cardOrRequisites', $validated)) {
            $updates['card_or_requisites'] = trim($validated['cardOrRequisites']);
        }
        if (array_key_exists('purpose', $validated)) {
            $updates['purpose'] = trim($validated['purpose']);
        }
        if (array_key_exists('amount', $validated)) {
            $updates['amount'] = round((float) $validated['amount'], 2);
        }
        if (array_key_exists('projectId', $validated)) {
            $updates['project_id'] = $validated['projectId'];
        }
        if (array_key_exists('desiredDate', $validated)) {
            $updates['desired_date'] = $validated['desiredDate'];
        }
        if (array_key_exists('priority', $validated)) {
            $updates['priority'] = $validated['priority'] ?: 'normal';
        }
        if (array_key_exists('comments', $validated)) {
            $updates['comments'] = $validated['comments'] !== null ? trim((string) $validated['comments']) : null;
        }
        if (array_key_exists('reportId', $validated)) {
            $updates['report_id'] = $validated['reportId'];
        }
        if (array_key_exists('status', $validated) && $validated['status']) {
            $newStatus = $validated['status'];
            if ($newStatus === 'paid' && $otherPaymentOrder->status !== 'paid') {
                $candidateReceipt = $request->input('receipt');
                if (is_string($candidateReceipt) && MediaController::isMediaUrl($candidateReceipt)) {
                    $candidateReceipt = MediaController::resolveMediaUrlToDataUri($candidateReceipt) ?? $otherPaymentOrder->receipt;
                }
                $resolvedReceipt = self::normalizeImageReceipt(is_string($candidateReceipt) ? $candidateReceipt : null)
                    ?: self::normalizeImageReceipt($otherPaymentOrder->receipt);

                if (!$resolvedReceipt) {
                    return response()->json([
                        'message' => 'Обязательно прикрепите фото чека, чтобы отметить заказ оплаченным.',
                    ], 422);
                }

                $result = self::completePaidOrder($otherPaymentOrder, $resolvedReceipt, $actorName ?: 'Financier', [
                    'projectId' => array_key_exists('projectId', $updates) ? $updates['projectId'] : $otherPaymentOrder->project_id,
                    'comments' => array_key_exists('comments', $updates) ? $updates['comments'] : null,
                    'amount' => array_key_exists('amount', $updates) ? $updates['amount'] : null,
                    'lang' => $validated['lang'] ?? 'ru',
                    'createExpenseReport' => true,
                    'notify' => true,
                ]);

                return response()->json($this->formatItem($result['order']));
            }

            $updates['status'] = $newStatus;
            if ($newStatus === 'pending') {
                $updates['paid_by'] = null;
                $updates['paid_at'] = null;
                if ($previousStatus === 'paid') {
                    $updates['receipt'] = null;
                    $updates['report_id'] = null;
                }
            }
        }

        $revertedFromPaid = $previousStatus === 'paid' && (($updates['status'] ?? null) === 'pending');
        $linkedReportIdToDelete = $revertedFromPaid ? $otherPaymentOrder->report_id : null;

        DB::transaction(function () use ($otherPaymentOrder, $updates, $revertedFromPaid, $linkedReportIdToDelete) {
            $otherPaymentOrder->update($updates);

            if ($revertedFromPaid) {
                if ($linkedReportIdToDelete) {
                    Report::whereKey($linkedReportIdToDelete)->delete();
                }
                if ($otherPaymentOrder->one_time_payment_id) {
                    OneTimePayment::where('id', $otherPaymentOrder->one_time_payment_id)
                        ->where('status', 'paid')
                        ->update(['status' => 'ordered']);
                }
            }
        });

        $otherPaymentOrder->refresh();
        $otherPaymentOrder->load('project');

        if (
            isset($updates['status']) &&
            $updates['status'] !== $previousStatus &&
            $updates['status'] === 'rejected'
        ) {
            try {
                TelegramService::clearOrderNotificationKeyboards((int) $otherPaymentOrder->id);
                TelegramService::sendOtherPaymentOrderNotification($otherPaymentOrder, 'rejected', $validated['lang'] ?? 'ru');
                TelegramService::notifyOrderCreatorStatus($otherPaymentOrder, 'rejected');
            } catch (\Throwable $e) {
                Log::warning('Failed to send other payment order status notification: ' . $e->getMessage());
            }
        } elseif (!in_array((string) $otherPaymentOrder->status, ['paid', 'rejected'], true)) {
            $newAmount = (float) ($otherPaymentOrder->amount ?? 0);
            $newRecipient = (string) ($otherPaymentOrder->recipient ?? '');
            $newCard = (string) ($otherPaymentOrder->card_or_requisites ?? '');
            $newPurpose = (string) ($otherPaymentOrder->purpose ?? '');
            $newDesiredDate = $otherPaymentOrder->desired_date
                ? (is_string($otherPaymentOrder->desired_date) ? substr($otherPaymentOrder->desired_date, 0, 10) : $otherPaymentOrder->desired_date->format('Y-m-d'))
                : null;
            $newPriority = (string) ($otherPaymentOrder->priority ?? 'normal');
            $newComments = (string) ($otherPaymentOrder->comments ?? '');

            $detailsChanged =
                abs($newAmount - $previousAmount) >= 0.01
                || $newRecipient !== $previousRecipient
                || $newCard !== $previousCard
                || $newPurpose !== $previousPurpose
                || $otherPaymentOrder->project_id !== $previousProjectId
                || $newDesiredDate !== $previousDesiredDate
                || $newPriority !== $previousPriority
                || $newComments !== $previousComments;

            if ($detailsChanged) {
                $changeLines = [];
                if (abs($newAmount - $previousAmount) >= 0.01) {
                    $changeLines[] = "• 💰 <b>Сумма:</b> "
                        . number_format($previousAmount, 0, '.', ' ') . " → "
                        . number_format($newAmount, 0, '.', ' ') . " UZS";
                }
                if ($newCard !== $previousCard) {
                    $changeLines[] = "• 💳 <b>Реквизиты изменены:</b> " . TelegramService::formatCardForTelegram($newCard);
                }
                if ($newRecipient !== $previousRecipient) {
                    $changeLines[] = "• 👤 <b>Кому:</b> " . TelegramService::escape($newRecipient);
                }
                if ($newPurpose !== $previousPurpose) {
                    $changeLines[] = "• 🎯 <b>Цель:</b> " . TelegramService::escape($newPurpose);
                }
                if ($newPriority !== $previousPriority && $newPriority === 'urgent') {
                    $changeLines[] = "• 🔴 <b>Приоритет:</b> СРОЧНЫЙ";
                }

                try {
                    TelegramService::updateOtherPaymentOrderNotification($otherPaymentOrder, $changeLines, $actorName);
                } catch (\Throwable $e) {
                    Log::warning('Failed to update other payment order Telegram notification: ' . $e->getMessage());
                }
            }
        }

        if ($revertedFromPaid) {
            ActivityLogger::report('OTHER_PAYMENT_ORDER_REVERTED', "Оплаченный заказ #OP-{$otherPaymentOrder->id} возвращён в ожидание ({$actorName})", [
                'order_id' => $otherPaymentOrder->id,
                'deleted_report_id' => $linkedReportIdToDelete,
            ]);
        } else {
            ActivityLogger::report('OTHER_PAYMENT_ORDER_UPDATED', "Обновлён заказ прочего платежа #OP-{$otherPaymentOrder->id} (статус: {$otherPaymentOrder->status})", [
                'order_id' => $otherPaymentOrder->id,
                'status' => $otherPaymentOrder->status,
            ]);
        }

        return response()->json($this->formatItem($otherPaymentOrder));
    }

    public function pay(Request $request, OtherPaymentOrder $otherPaymentOrder)
    {
        if ($request->input('projectId') === '') {
            $request->merge(['projectId' => null]);
        }

        $validated = $request->validate([
            'receipt' => 'nullable|string',
            'date' => 'nullable|date',
            'projectId' => 'nullable|exists:projects,id',
            'comments' => 'nullable|string|max:2000',
            'amount' => 'nullable|numeric|gt:0|max:1000000000',
            'createExpenseReport' => 'nullable|boolean',
            'lang' => 'nullable|string|in:ru,uz,en',
        ]);

        $authUser = app(AuthService::class)->resolveUserFromRequest($request);
        if (!$this->canManagePaymentStatus($authUser)) {
            return response()->json([
                'message' => 'Только финансист или Super Admin может отмечать заказ оплаченным.',
            ], 403);
        }
        $actorName = $authUser->name ?: $authUser->email;

        $rawIncoming = isset($validated['receipt']) ? trim((string) $validated['receipt']) : '';
        if ($rawIncoming !== '' && MediaController::isMediaUrl($rawIncoming)) {
            $rawIncoming = MediaController::resolveMediaUrlToDataUri($rawIncoming)
                ?: (is_string($otherPaymentOrder->receipt) ? $otherPaymentOrder->receipt : '');
        }
        if ($rawIncoming !== '' && self::normalizeImageReceipt($rawIncoming) === null) {
            return response()->json([
                'message' => 'Допускаются только изображения чеков (JPG, PNG, WebP).',
            ], 422);
        }

        $receipt = ($rawIncoming !== '' ? self::normalizeImageReceipt($rawIncoming) : null)
            ?: self::normalizeImageReceipt($otherPaymentOrder->receipt);

        if (!$receipt) {
            return response()->json([
                'message' => 'Обязательно прикрепите фото чека для подтверждения оплаты.',
            ], 422);
        }

        $shouldCreateReport = $request->has('createExpenseReport')
            ? (bool) ($validated['createExpenseReport'] ?? true)
            : true;

        $result = self::completePaidOrder($otherPaymentOrder, $receipt, $actorName, [
            'date' => $validated['date'] ?? null,
            'projectId' => array_key_exists('projectId', $validated) ? $validated['projectId'] : $otherPaymentOrder->project_id,
            'hasProjectOverride' => array_key_exists('projectId', $validated),
            'comments' => $validated['comments'] ?? null,
            'amount' => array_key_exists('amount', $validated) ? $validated['amount'] : null,
            'createExpenseReport' => $shouldCreateReport,
            'lang' => $validated['lang'] ?? 'ru',
            'notify' => true,
        ]);

        $paidOrder = $result['order'];
        $createdReport = $result['report'];

        return response()->json([
            'order' => $this->formatItem($paidOrder),
            'report' => $createdReport ? $this->formatReportItem($createdReport) : null,
        ]);
    }

    public static function normalizeImageReceipt(?string $receipt): ?string
    {
        if (!is_string($receipt)) {
            return null;
        }
        $trimmed = trim($receipt);
        if ($trimmed === '') {
            return null;
        }
        if (str_starts_with($trimmed, 'data:')) {
            return str_starts_with(strtolower($trimmed), 'data:image/') ? $trimmed : null;
        }
        if (preg_match('/\.pdf(\?.*)?$/i', $trimmed)) {
            return null;
        }
        return $trimmed;
    }

    /**
     * Mark an order paid with a verified receipt photo and automatically create an Other Expense report.
     *
     * @return array{order: OtherPaymentOrder, report: Report|null}
     */
    public static function completePaidOrder(
        OtherPaymentOrder $order,
        string $receipt,
        string $actorName,
        array $options = []
    ): array {
        $txResult = DB::transaction(function () use ($order, $receipt, $actorName, $options): array {
            $locked = OtherPaymentOrder::whereKey($order->id)->lockForUpdate()->first();
            if (!$locked) {
                throw new \RuntimeException("Payment order #{$order->id} not found.");
            }

            if ($locked->status === 'paid' && $locked->report_id) {
                $locked->load('project');
                return [
                    'alreadyCompleted' => true,
                    'previousStatus' => 'paid',
                    'order' => $locked,
                    'report' => Report::with('project')->find($locked->report_id),
                ];
            }

            $previousStatus = $locked->status;
            $shouldCreateReport = array_key_exists('createExpenseReport', $options)
                ? (bool) $options['createExpenseReport']
                : true;
            $finalAmount = (array_key_exists('amount', $options) && $options['amount'] !== null && (float) $options['amount'] > 0)
                ? round((float) $options['amount'], 2)
                : round((float) ($locked->amount ?? 0), 2);
            $createdReport = null;

            if ($shouldCreateReport && !$locked->report_id) {
                $targetProjectId = array_key_exists('projectId', $options)
                    ? $options['projectId']
                    : $locked->project_id;

                $extraComment = !empty($options['comments'])
                    ? trim((string) $options['comments'])
                    : (!empty($locked->comments) ? trim((string) $locked->comments) : '');

                $reportComments = trim(
                    "Заказ #OP-{$locked->id} | Кому: {$locked->recipient} | Реквизиты: {$locked->card_or_requisites}"
                    . ($extraComment !== '' ? ' | ' . $extraComment : '')
                );

                $reportCreator = !empty(trim((string) ($locked->created_by ?? '')))
                    ? trim((string) $locked->created_by)
                    : $actorName;

                $createdReport = Report::create([
                    'payment_type' => 'other',
                    'date' => !empty($options['date']) ? $options['date'] : now()->format('Y-m-d'),
                    'project_id' => $targetProjectId ?: null,
                    'destination' => $locked->purpose,
                    'comments' => $reportComments,
                    'receipt' => $receipt,
                    'total_amount' => $finalAmount,
                    'paid_amount' => $finalAmount,
                    'commission' => 0,
                    'price_per_slot' => $finalAmount,
                    'slots_count' => 1,
                    'paid_slots_count' => 1,
                    'created_by' => $reportCreator,
                ]);
                $createdReport->load('project');
            }

            $orderUpdates = [
                'status' => 'paid',
                'amount' => $finalAmount,
                'commission' => 0,
                'receipt' => $receipt,
                'paid_by' => $locked->paid_by ?: $actorName,
                'paid_at' => $locked->paid_at ?: now(),
            ];

            if ($createdReport) {
                $orderUpdates['report_id'] = $createdReport->id;
                if (!empty($options['hasProjectOverride'])) {
                    $orderUpdates['project_id'] = $options['projectId'] ?? null;
                }
            }
            if (!empty($options['comments'])) {
                $orderUpdates['comments'] = trim((string) $options['comments']);
            }

            $locked->update($orderUpdates);
            $locked->refresh();
            $locked->load('project');

            if ($locked->one_time_payment_id) {
                OneTimePayment::where('id', $locked->one_time_payment_id)
                    ->update(['status' => 'paid']);
            }

            return [
                'alreadyCompleted' => false,
                'previousStatus' => $previousStatus,
                'order' => $locked,
                'report' => $createdReport,
            ];
        });

        if (!empty($txResult['alreadyCompleted'])) {
            return [
                'order' => $txResult['order'],
                'report' => $txResult['report'],
            ];
        }

        $order = $txResult['order'];
        $createdReport = $txResult['report'];
        $previousStatus = $txResult['previousStatus'];

        $lang = (string) ($options['lang'] ?? 'ru');
        if ($createdReport) {
            TelegramService::dispatchCompletedReportDelivery($createdReport, $receipt, $lang, $createdReport->created_by ?: $actorName);
        }

        if (($options['notify'] ?? true) && $previousStatus !== 'paid') {
            try {
                TelegramService::clearOrderNotificationKeyboards((int) $order->id);
                TelegramService::sendOtherPaymentOrderNotification($order, 'paid', $lang);
                TelegramService::notifyOrderCreatorStatus($order, 'paid');
            } catch (\Throwable $e) {
                Log::warning('Failed to send payment confirmation DM: ' . $e->getMessage());
            }
        }

        ActivityLogger::report('OTHER_PAYMENT_ORDER_PAID', "Оплачен заказ прочего платежа #OP-{$order->id} ({$actorName})", [
            'order_id' => $order->id,
            'report_id' => $order->report_id,
        ]);

        return [
            'order' => $order,
            'report' => $createdReport,
        ];
    }

    public function formatReportItem(Report $createdReport): array
    {
        return app(ReportController::class)->formatReport($createdReport);
    }

    public function destroy(Request $request, OtherPaymentOrder $otherPaymentOrder)
    {
        $authUser = app(AuthService::class)->resolveUserFromRequest($request);
        if (!$authUser) {
            return response()->json(['message' => 'Требуется авторизация.'], 401);
        }

        if ($otherPaymentOrder->status === 'paid') {
            return response()->json([
                'message' => 'Нельзя удалить оплаченный заказ. Сначала верните его в ожидание (доступно только Super Admin).',
            ], 422);
        }

        if (!$this->canEditOrDeleteActiveOrder($authUser, $otherPaymentOrder)) {
            return response()->json([
                'message' => 'Недостаточно прав для удаления этого заказа.',
            ], 403);
        }

        $id = $otherPaymentOrder->id;
        $otherPaymentOrder->delete();

        ActivityLogger::report('OTHER_PAYMENT_ORDER_DELETED', "Удалён заказ прочего платежа #OP-{$id}", [
            'order_id' => $id,
        ]);

        return response()->json(['success' => true]);
    }

    private function isSuperAdmin(?User $user): bool
    {
        return $user?->role === UserRole::SuperAdmin;
    }

    private function canManagePaymentStatus(?User $user): bool
    {
        return in_array($user?->role, [UserRole::SuperAdmin, UserRole::Financier], true);
    }

    private function isOrderOwner(?User $user, OtherPaymentOrder $order): bool
    {
        if (!$user || empty($order->created_by)) {
            return false;
        }
        $createdBy = mb_strtolower(trim((string) $order->created_by));
        $name = mb_strtolower(trim((string) ($user->name ?? '')));
        $email = mb_strtolower(trim((string) ($user->email ?? '')));

        return ($name !== '' && $createdBy === $name) || ($email !== '' && $createdBy === $email);
    }

    private function canEditOrDeleteActiveOrder(?User $user, OtherPaymentOrder $order): bool
    {
        if (!$user) {
            return false;
        }
        if (in_array($user->role, [UserRole::SuperAdmin, UserRole::Financier, UserRole::PrManager], true)) {
            return true;
        }

        return $this->isOrderOwner($user, $order);
    }

    public function formatItem(OtherPaymentOrder $order): array
    {
        $rawReceipt = $order->receipt;
        $receiptValue = ($rawReceipt === MediaController::DATA_URI_PLACEHOLDER || MediaController::isDataUri($rawReceipt))
            ? MediaController::signedUrl('api.media.other-order-receipt', ['order' => $order->id])
            : $rawReceipt;

        return [
            'id' => (string) $order->id,
            'formattedId' => '#OP-' . $order->id,
            'projectId' => $order->project_id ? (string) $order->project_id : null,
            'projectName' => $order->project?->name ?? null,
            'oneTimePaymentId' => $order->one_time_payment_id ? (string) $order->one_time_payment_id : null,
            'recipient' => $order->recipient,
            'cardOrRequisites' => $order->card_or_requisites,
            'purpose' => $order->purpose,
            'amount' => (float) $order->amount,
            'commission' => (float) ($order->commission ?? 0),
            'totalWithCommission' => round((float) $order->amount + (float) ($order->commission ?? 0), 2),
            'desiredDate' => $order->desired_date ? $order->desired_date->format('Y-m-d') : null,
            'priority' => $order->priority ?? 'normal',
            'comments' => $order->comments,
            'receipt' => $receiptValue,
            'hasReceipt' => !empty($rawReceipt),
            'status' => $order->status ?? 'pending',
            'createdBy' => $order->created_by,
            'paidBy' => $order->paid_by,
            'paidAt' => $order->paid_at ? $order->paid_at->toISOString() : null,
            'reportId' => $order->report_id ? (string) $order->report_id : null,
            'createdAt' => $order->created_at ? $order->created_at->toISOString() : now()->toISOString(),
        ];
    }
}
