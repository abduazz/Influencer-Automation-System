<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Project;
use App\Models\User;
use App\Services\AuthService;
use App\Services\SubdomainService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class BootstrapController extends Controller
{
    /**
     * Lightweight SSR shell payload for initial HTML render (excludes heavy transactional tables).
     */
    public function getShellBootstrapData(?Request $request = null, ?User $authUser = null): array
    {
        $request = $request ?? request();
        $authService = app(AuthService::class);
        $authUser = $authUser ?? $authService->resolveUserFromRequest($request);
        $userCtrl = app(UserController::class);
        $projCtrl = app(ProjectController::class);
        $subdomainCtrl = app(SubdomainController::class);
        $kanbanCtrl = app(KanbanColumnController::class);

        $allProjects = Project::all();

        return [
            'users' => $userCtrl->getItemsArray(),
            'projects' => $projCtrl->getItemsArray($request, $allProjects),
            'allProjects' => $projCtrl->formatProjectsCollection($allProjects),
            'subdomains' => $subdomainCtrl->getItemsArray($allProjects),
            'kanbanColumns' => $kanbanCtrl->getItemsArray(),
            'activeSubdomain' => SubdomainService::resolve($request),
            'currentUser' => $authUser ? $authService->formatUserPayload($authUser) : null,
        ];
    }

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

        $allProjects = Project::all();

        return [
            'users' => $userCtrl->getItemsArray(),
            'projects' => $projCtrl->getItemsArray($request, $allProjects),
            'allProjects' => $projCtrl->formatProjectsCollection($allProjects),
            'subdomains' => $subdomainCtrl->getItemsArray($allProjects),
            'integrations' => $intCtrl->getItemsArray($request),
            'reports' => $repCtrl->getItemsArray($request, $allProjects),
            'submissions' => $subCtrl->getItemsArray($request),
            'kanbanColumns' => $kanbanCtrl->getItemsArray(),
            'bloggerRequisites' => $intCtrl->getRequisitesArray(),
            'oneTimePayments' => $oneTimeCtrl->getItemsArray(),
            'otherPaymentOrders' => $otherOrderCtrl->getItemsArray($request),
            'activeSubdomain' => SubdomainService::resolve($request),
            'currentUser' => $authUser ? $authService->formatUserPayload($authUser) : null,
        ];
    }

    public function index(Request $request): JsonResponse
    {
        return response()->json($this->getBootstrapData($request));
    }
}
