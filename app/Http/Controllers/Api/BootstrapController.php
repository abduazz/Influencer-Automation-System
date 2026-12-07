<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\AuthService;
use App\Services\SubdomainService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class BootstrapController extends Controller
{
    public function getBootstrapData(?Request $request = null): array
    {
        $request = $request ?? request();
        $authService = app(AuthService::class);
        $authUser = $authService->resolveUserFromRequest($request);
        $userCtrl = app(UserController::class);
        $projCtrl = app(ProjectController::class);
        $intCtrl = app(IntegrationController::class);
        $repCtrl = app(ReportController::class);
        $subCtrl = app(BloggerSubmissionController::class);
        $kanbanCtrl = app(KanbanColumnController::class);

        $subdomainCtrl = app(SubdomainController::class);
        $oneTimeCtrl = app(OneTimePaymentController::class);
        $otherOrderCtrl = app(OtherPaymentOrderController::class);

        return [
            'users' => $userCtrl->index()->getData(true),
            'projects' => $projCtrl->index($request)->getData(true),
            'allProjects' => \App\Models\Project::all()->map(fn($p) => [
                'id' => (string) $p->id,
                'name' => $p->name,
                'prefix' => $p->prefix ?? '',
                'description' => $p->description ?? '',
                'telegramThreadId' => $p->telegram_thread_id ?? '',
                'telegramSubmissionsThreadId' => $p->telegram_submissions_thread_id ?? '',
                'telegramChatId' => $p->telegram_chat_id ?? '',
                'telegramTopicId' => $p->telegram_topic_id ?? '',
                'telegramSubmissionsTopicId' => $p->telegram_submissions_topic_id ?? '',
                'monthlyLimit' => $p->monthly_limit !== null ? (int) $p->monthly_limit : null,
                'subdomain' => $p->subdomain ?? '1',
                'createdAt' => $p->created_at->format('Y-m-d'),
            ])->toArray(),
            'subdomains' => $subdomainCtrl->index()->getData(true),
            'integrations' => $intCtrl->index($request)->getData(true),
            'reports' => $repCtrl->index($request)->getData(true),
            'submissions' => $subCtrl->index($request)->getData(true),
            'kanbanColumns' => $kanbanCtrl->index()->getData(true),
            'bloggerRequisites' => $intCtrl->getRequisites()->getData(true),
            'oneTimePayments' => $oneTimeCtrl->index()->getData(true),
            'otherPaymentOrders' => $otherOrderCtrl->index($request)->getData(true),
            'activeSubdomain' => SubdomainService::resolve($request),
            'currentUser' => $authUser ? $authService->formatUserPayload($authUser) : null,
        ];
    }

    public function index(Request $request): JsonResponse
    {
        return response()->json($this->getBootstrapData($request));
    }
}
