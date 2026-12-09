<?php

namespace App\Http\Controllers\API;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Facades\Cache;

class AuditLogController extends Controller
{
    /* ─── GET /admin/audit-logs ──────────────────────────────────────── */
    public function index(Request $request)
    {
        $query = AuditLog::query()->latest();

        // Search
        if ($q = $request->input('search')) {
            $query->where(function ($qb) use ($q) {
                $qb->where('actor', 'like', "%{$q}%")
                    ->orWhere('entity', 'like', "%{$q}%")
                    ->orWhere('detail', 'like', "%{$q}%")
                    ->orWhere('module', 'like', "%{$q}%")
                    ->orWhere('ip_address', 'like', "%{$q}%");
            });
        }

        // Filters
        if ($action = $request->input('action')) {
            $query->where('action', $action);
        }
        if ($role = $request->input('role')) {
            $query->where('actor_role', $role);
        }
        if ($module = $request->input('module')) {
            $query->where('module', $module);
        }
        if ($severity = $request->input('severity')) {
            $query->where('severity', $severity);
        }

        // Date range
        if ($from = $request->input('date_from')) {
            $query->where('created_at', '>=', \Carbon\Carbon::parse($from)->startOfDay());
        }
        if ($to = $request->input('date_to')) {
            $query->where('created_at', '<', \Carbon\Carbon::parse($to)->startOfDay()->addDay());
        }

        // Sort
        $sort = $request->input('sort', 'desc') === 'asc' ? 'asc' : 'desc';
        $query->orderBy('created_at', $sort);

        $perPage = (int) $request->input('per_page', 10);
        $logs = $query->paginate($perPage);

        // Cached stats and filter options (60s TTL) to prevent repeated full-table scans
        $meta = Cache::remember('audit_logs_meta', 60, function () {
            $stats = AuditLog::selectRaw('action, count(*) as count')
                ->groupBy('action')
                ->pluck('count', 'action');

            $roles = AuditLog::distinct()->pluck('actor_role');
            $modules = AuditLog::distinct()->whereNotNull('module')->pluck('module');

            return [
                'stats' => $stats,
                'roles' => $roles,
                'modules' => $modules,
            ];
        });

        return response()->json([
            'logs' => $logs,
            'stats' => $meta['stats'],
            'roles' => $meta['roles'],
            'modules' => $meta['modules'],
        ]);
    }

    /* ─── GET /admin/audit-logs/{id} ────────────────────────────────── */
    public function show(AuditLog $auditLog)
    {
        return response()->json(['log' => $auditLog]);
    }

    /* ─── POST /admin/audit-logs ─────────────────────────────────────── */
    public function store(Request $request)
    {
        $validator = Validator::make($request->all(), $this->rules(false));
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }

        $data = $validator->validated();
        // A hand-written entry is always marked as such, so it can't pass for a system record.
        $data['metadata'] = array_merge($data['metadata'] ?? [], [
            'manual_entry' => true,
            'entered_by'   => auth()->user()->name ?? 'Admin',
        ]);
        $log = AuditLog::create($data + ['ip_address' => $request->ip()]);
        Cache::forget('audit_logs_meta');

        return response()->json(['log' => $log, 'message' => 'Log entry created.'], 201);
    }

    /* ─── PUT /admin/audit-logs/{id} ────────────────────────────────── */
    public function update(Request $request, AuditLog $auditLog)
    {
        $validator = Validator::make($request->all(), $this->rules(true));
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }

        $data = $validator->validated();
        $before = $auditLog->only(array_keys($data));
        $data['metadata'] = array_merge((array) ($data['metadata'] ?? $auditLog->metadata ?? []), [
            'edited_by' => auth()->user()->name ?? 'Admin',
            'edited_at' => now()->toDateTimeString(),
        ]);
        $auditLog->update($data);

        $this->trace('update', "Edited audit entry #{$auditLog->id}", ['audit_log_id' => $auditLog->id, 'before' => $before]);

        return response()->json(['log' => $auditLog->fresh(), 'message' => 'Log entry updated.']);
    }

    /* ─── DELETE /admin/audit-logs/{id} ─────────────────────────────── */
    public function destroy(AuditLog $auditLog)
    {
        $id = $auditLog->id;
        $snapshot = $auditLog->only(['actor', 'action', 'entity', 'detail', 'created_at']);
        $auditLog->delete();
        $this->trace('delete', "Deleted audit entry #{$id}", ['deleted' => [$id => $snapshot]]);

        return response()->json(['message' => 'Log entry deleted.']);
    }

    /* ─── DELETE|POST /admin/audit-logs/bulk-delete ─────────────────── */
    public function bulkDelete(Request $request)
    {
        $request->validate([
            'ids'   => 'required|array|min:1|max:500',
            'ids.*' => 'integer|distinct',
        ], ['ids.required' => 'Select at least one entry.']);

        $ids = AuditLog::whereIn('id', $request->ids)->pluck('id')->all();
        $deleted = AuditLog::whereIn('id', $ids)->delete();
        if ($deleted > 0) {
            $this->trace('delete', "Deleted {$deleted} audit entr" . ($deleted === 1 ? 'y' : 'ies'), ['deleted_ids' => $ids]);
        }

        return response()->json(['message' => "{$deleted} entr" . ($deleted === 1 ? 'y' : 'ies') . ' deleted.', 'deleted' => $deleted]);
    }

    /* ─── GET /admin/audit-logs/export ──────────────────────────────── */
    public function export(Request $request)
    {
        $cell = function ($value): string {
            $value = (string) $value;
            // Stop spreadsheet apps from running a cell as a formula.
            if ($value !== '' && in_array($value[0], ['=', '+', '-', '@', "\t", "\r"], true)) {
                $value = "'" . $value;
            }

            return '"' . str_replace('"', '""', $value) . '"';
        };

        $csv = "\xEF\xBB\xBF" . implode(',', array_map($cell, ['ID', 'Actor', 'Role', 'Action', 'Entity', 'Module', 'Detail', 'IP', 'Session', 'Severity', 'Created At'])) . "\n";
        foreach (AuditLog::latest()->cursor() as $l) {
            $csv .= implode(',', array_map($cell, [
                $l->id, $l->actor, $l->actor_role, $l->action, $l->entity, $l->module,
                $l->detail, $l->ip_address, $l->session_id, $l->severity, $l->created_at,
            ])) . "\n";
        }

        return response($csv, 200, [
            'Content-Type'        => 'text/csv; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="audit_logs_' . now()->format('Y-m-d') . '.csv"',
        ]);
    }

    /** @return array<string, string> */
    private function rules(bool $partial): array
    {
        $req = $partial ? 'sometimes|required|' : 'required|';

        return [
            'actor'      => $req . 'string|max:255',
            'actor_role' => $req . 'string|max:100',
            'action'     => $req . 'in:' . implode(',', AuditLog::ACTIONS),
            'entity'     => $req . 'string|max:255',
            'module'     => 'nullable|string|max:100',
            'detail'     => $req . 'string|max:2000',
            'ip_address' => 'nullable|ip',
            'session_id' => 'nullable|string|max:255',
            'severity'   => 'nullable|in:info,warning,danger',
            'metadata'   => 'nullable|array',
        ];
    }

    /** Changing the audit trail is itself recorded, so it can never happen silently. */
    private function trace(string $action, string $detail, array $metadata): void
    {
        Cache::forget('audit_logs_meta');
        AuditLog::log($action, 'Audit Log', $detail, [
            'actor'      => auth()->user()->name ?? 'Admin',
            'actor_role' => 'admin',
            'module'     => 'Audit Logs',
            'severity'   => 'warning',
            'metadata'   => $metadata,
        ]);
    }
}
