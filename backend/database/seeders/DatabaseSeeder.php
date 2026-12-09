<?php

namespace Database\Seeders;

use App\Models\User;
use App\Models\Service;
use App\Models\Appointment;
use App\Models\TherapistAvailability;
use Illuminate\Database\Seeder;
use Spatie\Permission\Models\Role;
use Spatie\Permission\Models\Permission;
use Carbon\Carbon;

class DatabaseSeeder extends Seeder
{
    /**
     * Seed the application's database.
     */
    public function run(): void
    {
        // Reset cached roles and permissions
        app()[\Spatie\Permission\PermissionRegistrar::class]->forgetCachedPermissions();

        // Create roles if they don't exist
        $adminRole     = Role::firstOrCreate(['name' => 'admin',     'guard_name' => 'web']);
        $therapistRole = Role::firstOrCreate(['name' => 'therapist', 'guard_name' => 'web']);
        $clientRole    = Role::firstOrCreate(['name' => 'client',    'guard_name' => 'web']);
        $staffRole     = Role::firstOrCreate(['name' => 'staff',     'guard_name' => 'web']);

        // Create RBAC permissions
        $permissions = [
            'view-dashboard',
            'manage-appointments',
            'manage-therapists',
            'manage-availability',
            'manage-customers',
            'manage-services',
            'manage-staff',
            'view-reports',
        ];

        foreach ($permissions as $perm) {
            Permission::firstOrCreate(['name' => $perm, 'guard_name' => 'web']);
        }

        // Assign RBAC permissions to roles
        $adminRole->syncPermissions(Permission::all());
        $staffRole->syncPermissions([
            'view-dashboard',
            'manage-appointments',
            'manage-therapists',
            'manage-availability',
            'manage-customers',
        ]);
        $therapistRole->syncPermissions([
            'view-dashboard',
            'manage-availability',
        ]);
        $clientRole->syncPermissions([
            'view-dashboard',
        ]);

        // Create Admin User
        $admin = User::firstOrCreate(
            ['email' => 'admin@example.com'],
            [
                'name' => 'System Administrator',
                'password' => bcrypt('password'),
            ]
        );
        $admin->syncRoles([$adminRole]);

        // Create Client User
        $client = User::firstOrCreate(
            ['email' => 'client@example.com'],
            [
                'name' => 'Jane Client',
                'password' => bcrypt('password'),
            ]
        );
        $client->syncRoles([$clientRole]);

        // Create Staff User
        $staff = User::firstOrCreate(
            ['email' => 'staff@example.com'],
            [
                'name'     => 'Staff Coordinator',
                'password' => bcrypt('password'),
            ]
        );
        $staff->syncRoles([$staffRole]);

        // Seed real staff (Jacky, Quenay, Lily, Jade, Allysa)
        $this->call(StaffSeeder::class);

        // Resolve real therapists for appointment seeds
        $therapist1 = User::where('email', 'jacky@example.com')->first() ?? $admin;
        $therapist2 = User::where('email', 'quenay@example.com')->first() ?? $admin;
        $therapist3 = User::where('email', 'lily@example.com')->first() ?? $admin;

        // Seed Services
        $services = [
            [
                'name' => 'Swedish Massage',
                'category' => 'Massage Therapy',
                'price' => 749.00,
                'duration' => 60,
                'image' => 'https://images.unsplash.com/photo-1639162906614-0603b0ae95fd?auto=format&fit=crop&crop=entropy&w=800&h=600&q=75',
                'description' => 'Classic relaxing full-body massage with long, gliding strokes.'
            ],
            [
                'name' => 'Deep Tissue Massage',
                'category' => 'Massage Therapy',
                'price' => 849.00,
                'duration' => 60,
                'image' => 'https://images.unsplash.com/photo-1741522509438-a120c0bb5e88?auto=format&fit=crop&crop=entropy&w=800&h=600&q=75',
                'description' => 'Firm pressure targeting deep muscle layers and chronic tension.'
            ],
            [
                'name' => 'Traditional Massage',
                'category' => 'Massage Therapy',
                'price' => 749.00,
                'duration' => 60,
                'image' => 'https://images.unsplash.com/photo-1745327883508-b6cd32e5dde5?auto=format&fit=crop&crop=entropy&w=800&h=600&q=75',
                'description' => 'Standard relaxation massage using medium pressure.'
            ],
            [
                'name' => 'Thai Massage',
                'category' => 'Massage Therapy',
                'price' => 849.00,
                'duration' => 60,
                'image' => 'https://images.unsplash.com/photo-1775133262667-316bd4d9e5b5?auto=format&fit=crop&crop=entropy&w=800&h=600&q=75',
                'description' => 'Assisted stretching and acupressure for flexibility and relief.'
            ],
            [
                'name' => 'Post Natal Massage',
                'category' => 'Massage Therapy',
                'price' => 899.00,
                'duration' => 60,
                'image' => 'https://images.unsplash.com/photo-1519824145371-296894a0daa9?auto=format&fit=crop&crop=entropy&w=800&h=600&q=75',
                'description' => 'Gentle restorative massage for mothers after childbirth.'
            ],
            [
                'name' => 'Hard Massage',
                'category' => 'Massage Therapy',
                'price' => 849.00,
                'duration' => 60,
                'image' => 'https://images.unsplash.com/photo-1591343395082-e120087004b4?auto=format&fit=crop&crop=entropy&w=800&h=600&q=75',
                'description' => 'Deep, intense pressure for serious muscle tension relief.'
            ],
            [
                'name' => 'Manicure',
                'category' => 'Nail Care',
                'price' => 299.00,
                'duration' => 30,
                'image' => 'https://images.unsplash.com/photo-1690749138086-7422f71dc159?auto=format&fit=crop&crop=entropy&w=800&h=600&q=75',
                'description' => 'Professional manicure including shaping, cuticle care, and polish.'
            ],
            [
                'name' => 'Pedicure',
                'category' => 'Nail Care',
                'price' => 299.00,
                'duration' => 30,
                'image' => 'https://images.unsplash.com/photo-1664643411326-6c589531be3c?auto=format&fit=crop&crop=entropy&w=800&h=600&q=75',
                'description' => 'Professional pedicure with soak, scrub, shaping, and polish.'
            ],
        ];

        foreach ($services as $srv) {
            Service::firstOrCreate(['name' => $srv['name']], $srv);
        }

        // Fetch spawned services to assign IDs
        $swedish = Service::where('name', 'Swedish Massage')->first();
        $deep = Service::where('name', 'Deep Tissue Massage')->first();
        $traditional = Service::where('name', 'Traditional Massage')->first();

        // Therapist availability is handled by StaffSeeder (7 days from today for each)
        // Add extra historical dates for appointment seeds
        TherapistAvailability::firstOrCreate([
            'therapist_id' => $therapist1->id,
            'date' => Carbon::today()->format('Y-m-d'),
        ]);
        TherapistAvailability::firstOrCreate([
            'therapist_id' => $therapist2->id,
            'date' => Carbon::today()->format('Y-m-d'),
        ]);
        TherapistAvailability::firstOrCreate([
            'therapist_id' => $therapist3->id,
            'date' => Carbon::today()->addDay()->format('Y-m-d'),
        ]);

        // Seed Appointments
        // 1. Confirmed today, assigned to John Therapist
        Appointment::firstOrCreate([
            'client_id' => $client->id,
            'therapist_id' => $therapist1->id,
            'service_id' => $swedish->id,
            'datetime' => Carbon::parse('2026-07-11 14:00:00')->format('Y-m-d H:i:s'),
            'status' => 'Confirmed',
            'notes' => 'Prefers firm pressure on the shoulders. Lavender scent.',
        ]);

        // 2. Pending tomorrow (July 12th), unassigned
        Appointment::firstOrCreate([
            'client_id' => $client->id,
            'therapist_id' => null,
            'service_id' => $deep->id,
            'datetime' => Carbon::parse('2026-07-12 10:00:00')->format('Y-m-d H:i:s'),
            'status' => 'Pending',
            'notes' => 'Please request a therapist who specializes in lower back tension.',
        ]);

        // 3. Confirmed July 13th, assigned to Maria Santos
        Appointment::firstOrCreate([
            'client_id' => $client->id,
            'therapist_id' => $therapist2->id,
            'service_id' => $traditional->id,
            'datetime' => Carbon::parse('2026-07-13 15:30:00')->format('Y-m-d H:i:s'),
            'status' => 'Confirmed',
            'notes' => 'First-time guest — prefers medium pressure.',
        ]);
    }
}
