<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\OneTimePayment;
use App\Models\OtherPaymentOrder;
use App\Models\Report;
use App\Services\ActivityLogger;
use App\Services\AuthService;
use App\Services\TelegramService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;

class OtherPaymentOrderController extends Controller
{
    public function index(Request $request)
    {
        if (!Schema::hasTable('other_payment_orders')) {
            return response()->json([]);
        }

        $authUser = app(AuthService::class)->resolveUserFromRequest($request);
        $allowedProjectIds = null;
        if ($authUser && $authUser->role->value !== 'super_admin' && !empty($authUser->allowed_projects)) {
            $allowedProjectIds = array_map('strval', $authUser->allowed_projects);
        }

        $orders = OtherPaymentOrder::with('project')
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
            ->values();

        return response()->json($orders);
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
            'commission' => 'nullable|numeric|min:0|max:1000000000',
            'status' => 'nullable|string|in:pending,approved,paid,rejected',
            'reportId' => 'nullable|exists:reports,id',
            'lang' => 'nullable|string|in:ru,uz,en',
        ]);

        $authUser = app(AuthService::class)->resolveUserFromRequest($request);
        $actorName = $authUser ? ($authUser->name ?: $authUser->email) : null;

        $previousStatus = $otherPaymentOrder->status;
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
        if (array_key_exists('commission', $validated)) {
            $updates['commission'] = max(0, round((float) ($validated['commission'] ?? 0), 2));
        }
        if (array_key_exists('reportId', $validated)) {
            $updates['report_id'] = $validated['reportId'];
        }
        if (array_key_exists('status', $validated) && $validated['status']) {
            $newStatus = $validated['status'];
            if ($newStatus === 'paid' && $otherPaymentOrder->status !== 'paid') {
                $candidateReceipt = $request->input('receipt');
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
                    'commission' => array_key_exists('commission', $updates) ? $updates['commission'] : $otherPaymentOrder->commission,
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
            }
        }

        $otherPaymentOrder->update($updates);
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
        }

        ActivityLogger::report('OTHER_PAYMENT_ORDER_UPDATED', "Обновлён заказ прочего платежа #OP-{$otherPaymentOrder->id} (статус: {$otherPaymentOrder->status})", [
            'order_id' => $otherPaymentOrder->id,
            'status' => $otherPaymentOrder->status,
        ]);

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
            'commission' => 'nullable|numeric|min:0|max:1000000000',
            'createExpenseReport' => 'nullable|boolean',
            'lang' => 'nullable|string|in:ru,uz,en',
        ]);

        $authUser = app(AuthService::class)->resolveUserFromRequest($request);
        $actorName = $authUser ? ($authUser->name ?: $authUser->email) : 'Financier';

        $rawIncoming = isset($validated['receipt']) ? trim((string) $validated['receipt']) : '';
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
            'commission' => array_key_exists('commission', $validated) ? $validated['commission'] : $otherPaymentOrder->commission,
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
        $previousStatus = $order->status;
        $shouldCreateReport = array_key_exists('createExpenseReport', $options)
            ? (bool) $options['createExpenseReport']
            : true;
        $commission = (array_key_exists('commission', $options) && $options['commission'] !== null)
            ? max(0, round((float) $options['commission'], 2))
            : max(0, round((float) ($order->commission ?? 0), 2));
        $baseAmount = (float) ($order->amount ?? 0);
        $totalWithCommission = round($baseAmount + $commission, 2);
        $createdReport = null;

        if ($shouldCreateReport && !$order->report_id) {
            $targetProjectId = array_key_exists('projectId', $options)
                ? $options['projectId']
                : $order->project_id;

            $extraComment = !empty($options['comments'])
                ? trim((string) $options['comments'])
                : (!empty($order->comments) ? trim((string) $order->comments) : '');

            $reportComments = trim(
                "Заказ #OP-{$order->id} | Кому: {$order->recipient} | Реквизиты: {$order->card_or_requisites}"
                . ($commission > 0
                    ? ' | Заказ: ' . number_format($baseAmount, 0, '.', ' ') . ' UZS + Комиссия банка: ' . number_format($commission, 0, '.', ' ') . ' UZS'
                    : '')
                . ($extraComment !== '' ? ' | ' . $extraComment : '')
            );

            $createdReport = Report::create([
                'payment_type' => 'other',
                'date' => !empty($options['date']) ? $options['date'] : now()->format('Y-m-d'),
                'project_id' => $targetProjectId ?: null,
                'destination' => $order->purpose,
                'comments' => $reportComments,
                'receipt' => $receipt,
                'total_amount' => $totalWithCommission,
                'paid_amount' => $totalWithCommission,
                'commission' => $commission,
                'price_per_slot' => $totalWithCommission,
                'slots_count' => 1,
                'paid_slots_count' => 1,
                'created_by' => $actorName,
            ]);
            $createdReport->load('project');
        }

        $orderUpdates = [
            'status' => 'paid',
            'commission' => $commission,
            'receipt' => $receipt,
            'paid_by' => $order->paid_by ?: $actorName,
            'paid_at' => $order->paid_at ?: now(),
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

        $order->update($orderUpdates);
        $order->refresh();
        $order->load('project');

        if ($order->one_time_payment_id) {
            OneTimePayment::where('id', $order->one_time_payment_id)
                ->update(['status' => 'paid']);
        }

        $lang = (string) ($options['lang'] ?? 'ru');
        if ($createdReport) {
            TelegramService::dispatchCompletedReportDelivery($createdReport, $receipt, $lang, $actorName);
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
        return [
            'id' => (string) $createdReport->id,
            'formattedId' => $createdReport->formatted_id,
            'date' => $createdReport->date ? \Carbon\Carbon::parse($createdReport->date)->format('Y-m-d') : now()->format('Y-m-d'),
            'projectId' => $createdReport->project_id ? (string) $createdReport->project_id : null,
            'projectName' => $createdReport->project?->name ?? '',
            'destination' => $createdReport->destination,
            'channelBlogger' => $createdReport->channel_blogger,
            'bloggerPageLink' => $createdReport->blogger_page_link,
            'platform' => $createdReport->platform,
            'slotsCount' => $createdReport->slots_count,
            'paidSlotsCount' => $createdReport->paid_slots_count,
            'pricePerSlot' => (float) $createdReport->price_per_slot,
            'paidAmount' => (float) $createdReport->paid_amount,
            'commission' => (float) ($createdReport->commission ?? 0),
            'totalAmount' => (float) $createdReport->total_amount,
            'comments' => $createdReport->comments ?? '',
            'slotsConfig' => $createdReport->slots_config ?? [],
            'paymentType' => $createdReport->payment_type,
            'receipt' => $createdReport->receipt,
            'receipts' => $createdReport->receipts,
            'telegramMessageUrl' => $createdReport->telegram_message_url ?? null,
            'telegramDuplicateMessageUrl' => $createdReport->telegram_duplicate_message_url ?? null,
            'createdBy' => $createdReport->created_by,
        ];
    }

    public function destroy(OtherPaymentOrder $otherPaymentOrder)
    {
        $id = $otherPaymentOrder->id;
        $otherPaymentOrder->delete();

        ActivityLogger::report('OTHER_PAYMENT_ORDER_DELETED', "Удалён заказ прочего платежа #OP-{$id}", [
            'order_id' => $id,
        ]);

        return response()->json(['success' => true]);
    }

    public function formatItem(OtherPaymentOrder $order): array
    {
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
            'receipt' => $order->receipt,
            'hasReceipt' => !empty($order->receipt),
            'status' => $order->status ?? 'pending',
            'createdBy' => $order->created_by,
            'paidBy' => $order->paid_by,
            'paidAt' => $order->paid_at ? $order->paid_at->toISOString() : null,
            'reportId' => $order->report_id ? (string) $order->report_id : null,
            'createdAt' => $order->created_at ? $order->created_at->toISOString() : now()->toISOString(),
        ];
    }
}
