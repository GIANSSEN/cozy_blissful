<?php

namespace App\Models;

// use Illuminate\Contracts\Auth\MustVerifyEmail;
use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;

use Laravel\Sanctum\HasApiTokens;
use Spatie\Permission\Traits\HasRoles;

use App\Traits\Auditable;

class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasApiTokens, HasFactory, Notifiable, HasRoles, Auditable;

    protected $guard_name = 'web';

    /**
     * The attributes that are mass assignable.
     *
     * @var list<string>
     */
    protected $fillable = [
        'name',
        'email',
        'password',
        'phone',
        'notes',
        'tier',
        'status',
        'specialty',
        'custom_permissions',
    ];

    /**
     * Appointments as a client.
     */
    public function appointments()
    {
        return $this->hasMany(Appointment::class, 'client_id');
    }

    /**
     * Availabilities as a therapist.
     */
    public function availabilities()
    {
        return $this->hasMany(TherapistAvailability::class, 'therapist_id');
    }

    /**
     * Get the user's effective permissions.
     * If user is admin, returns all permissions.
     * If custom_permissions is defined (non-null array), returns the custom permissions.
     * Otherwise, returns permissions inherited from the user's roles.
     *
     * @return array<string>
     */
    /** Accounts that may work / sign in (status 'active'; older rows without a status count as active). */
    public function scopeActive($query)
    {
        return $query->where(fn ($q) => $q->whereNull('status')->orWhere('status', 'active'));
    }

    public function getEffectivePermissions(): array
    {
        if ($this->hasRole('admin')) {
            return array_merge(['bookings', 'services', 'history', 'settings', 'analytics', 'userMgmt'], config('inventory.permissions', []));
        }

        if (!is_null($this->custom_permissions)) {
            // 'custom_permissions' is cast to array, so it is already decoded.
            $custom = (array) $this->custom_permissions;
            return array_values(array_unique($custom));
        }

        return $this->getAllPermissions()->pluck('name')->toArray();
    }

    /**
     * Check if user has a specific permission (either by role or custom override).
     */
    public function hasPermission(string $permission): bool
    {
        if ($this->hasRole('admin')) {
            return true;
        }

        return in_array($permission, $this->getEffectivePermissions(), true);
    }

    /**
     * The attributes that should be hidden for serialization.
     *
     * @var list<string>
     */
    protected $hidden = [
        'password',
        'remember_token',
    ];

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'custom_permissions' => 'array',
        ];
    }
}
