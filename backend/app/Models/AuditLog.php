<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class AuditLog extends Model
{
    use HasFactory;

    protected $fillable = [
        'actor',
        'actor_role',
        'action',
        'entity',
        'module',
        'detail',
        'ip_address',
        'session_id',
        'severity',
        'metadata',
    ];

    protected $casts = [
        'metadata' => 'array',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /** Values the audit_logs.action column accepts (DB check constraint). */
    public const ACTIONS = ['create', 'update', 'delete', 'login', 'config', 'access'];

    /** Descriptive event names mapped onto an allowed action. */
    private const ACTION_ALIASES = [
        'logout'                => 'login',
        'assign'                => 'update',
        'booking_limit_blocked' => 'access',
    ];

    /**
     * Helper: log an audit event anywhere in the app.
     *
     * Never throws — a failed audit write must not break the user's request.
     * An action outside ACTIONS is stored as its closest allowed action and the
     * original name is kept in metadata.event.
     */
    public static function log(
        string $action,
        string $entity,
        string $detail,
        array  $options = []
    ): ?self {
        $metadata = $options['metadata'] ?? null;
        if (! in_array($action, self::ACTIONS, true)) {
            $metadata = array_merge(is_array($metadata) ? $metadata : [], ['event' => $action]);
            $action = self::ACTION_ALIASES[$action] ?? 'access';
        }

        try {
            return static::create([
                'actor'      => $options['actor']      ?? 'System',
                'actor_role' => $options['actor_role'] ?? 'system',
                'action'     => $action,
                'entity'     => $entity,
                'module'     => $options['module']     ?? null,
                'detail'     => $detail,
                'ip_address' => $options['ip'] ?? $options['ip_address'] ?? request()?->ip(),
                'session_id' => $options['session']    ?? (request()?->hasSession() ? session()->getId() : null),
                'severity'   => $options['severity']   ?? 'info',
                'metadata'   => $metadata,
            ]);
        } catch (\Throwable $e) {
            \Illuminate\Support\Facades\Log::error('Audit log write failed: ' . $e->getMessage(), ['action' => $action, 'detail' => $detail]);

            return null;
        }
    }
}
