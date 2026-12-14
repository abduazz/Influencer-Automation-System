<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Project;
use App\Models\Subdomain;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class SubdomainController extends Controller
{
    /**
     * List all subdomains with associated project statistics.
     */
    public function getItemsArray($preloadedProjects = null): array
    {
        $allProjects = $preloadedProjects ?? Project::all();

        return Subdomain::orderBy('id', 'asc')->get()->map(function (Subdomain $sub) use ($allProjects) {
            $slug = (string) $sub->slug;

            $matchedProjects = $allProjects->filter(function ($project) use ($slug) {
                $pSub = (string) ($project->subdomain ?? '1');
                if ($slug === '1') {
                    return $pSub === '1' || $pSub === '';
                }
                return $pSub === $slug;
            })->values();

            return [
                'id' => (string) $sub->id,
                'slug' => $sub->slug,
                'name' => $sub->name,
                'description' => $sub->description ?? '',
                'projectsCount' => $matchedProjects->count(),
                'projects' => $matchedProjects->map(function ($p) {
                    return [
                        'id' => (string) $p->id,
                        'name' => $p->name,
                        'subdomain' => $p->subdomain ?? '1',
                        'monthlyLimit' => $p->monthly_limit,
                    ];
                })->values()->all(),
                'createdAt' => $sub->created_at ? $sub->created_at->format('Y-m-d') : '',
            ];
        })->values()->all();
    }

    public function index(): JsonResponse
    {
        return response()->json($this->getItemsArray());
    }

    protected function requireSuperAdmin(Request $request): void
    {
        $actor = app(\App\Services\AuthService::class)->resolveUserFromRequest($request);
        if (!$actor || !$actor->isSuperAdmin()) {
            abort(403, 'Только Супер-администратор может управлять субдоменами.');
        }
    }

    /**
     * Create a new subdomain and optionally assign existing projects to it.
     */
    public function store(Request $request): JsonResponse
    {
        $this->requireSuperAdmin($request);
        $request->validate([
            'slug' => [
                'required',
                'string',
                'max:50',
                'regex:/^[a-zA-Z0-9_-]+$/',
                'unique:subdomains,slug',
            ],
            'name' => 'required|string|max:255',
            'description' => 'nullable|string',
            'projectIds' => 'nullable|array',
            'projectIds.*' => 'integer|exists:projects,id',
        ], [
            'slug.regex' => 'Имя субдомена может содержать только латинские буквы, цифры, дефис и подчеркивание (например, "2" или "marketing").',
            'slug.unique' => 'Субдомен с таким именем уже существует.',
        ]);

        $cleanSlug = strtolower(trim($request->slug));

        $subdomain = Subdomain::create([
            'slug' => $cleanSlug,
            'name' => trim($request->name),
            'description' => $request->description ? trim($request->description) : null,
        ]);

        if (!empty($request->projectIds)) {
            Project::whereIn('id', $request->projectIds)->update([
                'subdomain' => $cleanSlug,
            ]);
        }

        \App\Services\ActivityLogger::subdomain('CREATED', "Создан субдомен '{$subdomain->slug}' ({$subdomain->name})", [
            'subdomain_id' => $subdomain->id,
            'slug' => $subdomain->slug,
            'name' => $subdomain->name,
            'assigned_project_ids' => $request->projectIds ?? [],
        ]);

        $allProjects = Project::where('subdomain', $cleanSlug)->get();

        return response()->json([
            'id' => (string) $subdomain->id,
            'slug' => $subdomain->slug,
            'name' => $subdomain->name,
            'description' => $subdomain->description ?? '',
            'projectsCount' => $allProjects->count(),
            'projects' => $allProjects->map(fn($p) => [
                'id' => (string) $p->id,
                'name' => $p->name,
                'subdomain' => $p->subdomain ?? '1',
            ]),
            'createdAt' => $subdomain->created_at->format('Y-m-d'),
        ], 201);
    }

    /**
     * Update subdomain name, description, or assigned projects.
     */
    public function update(Request $request, Subdomain $subdomain): JsonResponse
    {
        $this->requireSuperAdmin($request);
        $request->validate([
            'slug' => [
                'sometimes',
                'required',
                'string',
                'max:50',
                'regex:/^[a-zA-Z0-9_-]+$/',
                Rule::unique('subdomains', 'slug')->ignore($subdomain->id),
            ],
            'name' => 'required|string|max:255',
            'description' => 'nullable|string',
            'projectIds' => 'nullable|array',
            'projectIds.*' => 'integer|exists:projects,id',
        ]);

        $oldSlug = $subdomain->slug;
        $newSlug = $request->has('slug') ? strtolower(trim($request->slug)) : $oldSlug;

        // Do not allow renaming slug '1'
        if ($oldSlug === '1' && $newSlug !== '1') {
            return response()->json([
                'message' => 'Нельзя менять системный субдомен "1".'
            ], 422);
        }

        $subdomain->update([
            'slug' => $newSlug,
            'name' => trim($request->name),
            'description' => $request->description ? trim($request->description) : null,
        ]);

        // If slug changed, update all existing projects assigned to this slug
        if ($oldSlug !== $newSlug) {
            Project::where('subdomain', $oldSlug)->update(['subdomain' => $newSlug]);
        }

        // If projectIds provided, assign checked projects and move unchecked projects back to default '1'
        if ($request->has('projectIds')) {
            $selectedIds = array_map('intval', is_array($request->projectIds) ? $request->projectIds : []);
            if ($newSlug !== '1') {
                $unassignQuery = Project::where('subdomain', $newSlug);
                if (!empty($selectedIds)) {
                    $unassignQuery->whereNotIn('id', $selectedIds);
                }
                $unassignQuery->update(['subdomain' => '1']);
            }
            if (!empty($selectedIds)) {
                Project::whereIn('id', $selectedIds)->update(['subdomain' => $newSlug]);
            }
        }

        \App\Services\ActivityLogger::subdomain('UPDATED', "Обновлен субдомен '{$subdomain->slug}' ({$subdomain->name})", [
            'subdomain_id' => $subdomain->id,
            'slug' => $subdomain->slug,
            'name' => $subdomain->name,
            'old_slug' => $oldSlug,
        ]);

        $allProjects = Project::where('subdomain', $newSlug)->get();

        return response()->json([
            'id' => (string) $subdomain->id,
            'slug' => $subdomain->slug,
            'name' => $subdomain->name,
            'description' => $subdomain->description ?? '',
            'projectsCount' => $allProjects->count(),
            'projects' => $allProjects->map(fn($p) => [
                'id' => (string) $p->id,
                'name' => $p->name,
                'subdomain' => $p->subdomain ?? '1',
            ]),
            'createdAt' => $subdomain->created_at->format('Y-m-d'),
        ]);
    }

    /**
     * Move a single project to another subdomain.
     */
    public function moveProject(Request $request): JsonResponse
    {
        $this->requireSuperAdmin($request);
        $request->validate([
            'projectId' => 'required|integer|exists:projects,id',
            'targetSubdomain' => 'required|string|exists:subdomains,slug',
        ]);

        $project = Project::findOrFail($request->projectId);
        $oldSubdomain = $project->subdomain ?? '1';
        $newSubdomain = strtolower(trim($request->targetSubdomain));

        $project->update([
            'subdomain' => $newSubdomain,
        ]);

        \App\Services\ActivityLogger::subdomain('MOVE_PROJECT', "Проект '{$project->name}' (ID: {$project->id}) перемещен из '{$oldSubdomain}' в '{$newSubdomain}'", [
            'project_id' => $project->id,
            'project_name' => $project->name,
            'old_subdomain' => $oldSubdomain,
            'new_subdomain' => $newSubdomain,
        ]);

        return response()->json([
            'success' => true,
            'message' => "Проект «{$project->name}» успешно перемещен в субдомен {$project->subdomain}.",
            'project' => [
                'id' => (string) $project->id,
                'name' => $project->name,
                'subdomain' => $project->subdomain,
            ],
        ]);
    }

    /**
     * Delete a subdomain (moves all assigned projects safely back to '1').
     */
    public function destroy(Request $request, Subdomain $subdomain): JsonResponse
    {
        $this->requireSuperAdmin($request);
        if ($subdomain->slug === '1') {
            return response()->json([
                'message' => 'Основной субдомен "1" не может быть удален.',
            ], 422);
        }

        $deletedSlug = $subdomain->slug;
        $deletedName = $subdomain->name;

        // Reassign all projects in this subdomain safely back to '1'
        $reassignedCount = Project::where('subdomain', $subdomain->slug)->update([
            'subdomain' => '1',
        ]);

        $subdomain->delete();

        \App\Services\ActivityLogger::subdomain('DELETED', "Удален субдомен '{$deletedSlug}' ({$deletedName}). Перемещено проектов в '1': {$reassignedCount}", [
            'slug' => $deletedSlug,
            'name' => $deletedName,
            'reassigned_projects_count' => $reassignedCount,
        ]);

        return response()->json([
            'success' => true,
            'message' => 'Субдомен удален. Все его проекты перенесены в основное пространство (1).',
        ]);
    }
}
