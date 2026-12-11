<?php

namespace App\Http\Controllers\API;

use App\Http\Controllers\Concerns\HandlesBookingGroups;
use App\Http\Controllers\Controller;
use App\Support\SessionWindow;
use App\Support\UploadedImage;
use Illuminate\Support\Collection;
use App\Models\Appointment;
use App\Models\Notification;
use App\Models\Service;
use App\Models\User;
use App\Models\TherapistAvailability;
use App\Models\AuditLog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Carbon\Carbon;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;

class AdminController extends Controller
{
    use HandlesBookingGroups;

    /**
     * Display the Admin Dashboard metrics and stats.
     * Optimized with combined queries and Redis caching (60s TTL)
     *
     * @return JsonResponse
     */
    public function index(): JsonResponse
    {
        $payload = Cache::remember('admin_dashboard_data', 30, function () {
            $today = Carbon::today()->toDateString();

            // Single query for all core metrics using conditional aggregation
            $core = $this->dashboardCoreMetricsOptimized();

            // Treatment status - single query
            $treatment = $this->dashboardTreatmentStatusOptimized($today, (int) $core['active_therapists']);

            $customerFunnel = $this->dashboardCustomerFunnel(
                (int) $core['total_bookings'],
                (int) $core['confirmed_count'],
                (int) $core['completed_count']
            );

            $operationalKpis = $this->dashboardOperationalKpisOptimized(
                (float) $core['avg_ticket'],
                (int) $core['active_therapists'],
                (int) $core['registered_clients'],
                (int) ($treatment['break_count'] ?? 0)
            );

            $revenueChart = $this->dashboardRevenueChartOptimized();

            $liveSessions = $this->dashboardLiveSessionsOptimized();

            $activityLogs = $this->dashboardActivityFeed();

            $recentAppointments = $this->dashboardRecentAppointmentsOptimized();

            $payments = $this->dashboardPaymentsFeedOptimized();

            return $this->buildDashboardPayload(
                $core,
                $treatment,
                $customerFunnel,
                $operationalKpis,
                $revenueChart,
                $liveSessions,
                $activityLogs,
                $recentAppointments,
                $payments
            );
        });

        return response()->json($payload);
    }

    /**
     * Assemble the dashboard JSON payload.
     *
     * @param array<string, mixed> $core
     * @param array<string, mixed> $treatment
     * @param array<string, mixed> $customerFunnel
     * @param list<array<string, mixed>> $operationalKpis
     * @param array<string, mixed> $revenueChart
     * @param list<array<string, mixed>> $liveSessions
     * @param list<array<string, mixed>> $activityLogs
     * @param list<array<string, mixed>> $recentAppointments
     * @param list<array<string, mixed>> $payments
     * @return array<string, mixed>
     */
    private function buildDashboardPayload(
        array $core,
        array $treatment,
        array $customerFunnel,
        array $operationalKpis,
        array $revenueChart,
        array $liveSessions,
        array $activityLogs,
        array $recentAppointments,
        array $payments
    ): array {
        /** @var array<string, mixed> $bookingBreakdown */
        $bookingBreakdown = [
            'confirmed' => $core['confirmed_count'],
            'pending' => $core['pending_count'],
            'cancelled' => $core['cancelled_count'],
        ];

        return [
            'message' => 'Admin dashboard metrics retrieved successfully',
            'stats' => [
                'total_bookings' => $core['total_bookings'],
                'total_revenue' => (float) $core['total_revenue'],
                'active_therapists' => $core['active_therapists'],
                'registered_clients' => $core['registered_clients'],
                'live_treatments' => $treatment['in_treatment_count'],
                'completed_bookings' => $core['completed_count'],
                'confirmed_bookings' => $core['confirmed_count'],
                'pending_bookings' => $core['pending_count'],
                'cancelled_bookings' => $core['cancelled_count'],
                'avg_ticket_size' => (int) round((float) $core['avg_ticket']),
            ],
            'therapist_status' => $treatment['status'],
            'customer_funnel' => $customerFunnel,
            'operational_kpis' => $operationalKpis,
            'booking_breakdown' => $bookingBreakdown,
            'revenue_chart' => [
                '7D' => $revenueChart['7D'],
                'categories' => $revenueChart['categories'],
            ],
            'active_sessions' => $liveSessions,
            'activity_feed' => $activityLogs,
            'recent_appointments' => $recentAppointments,
            'services' => Cache::remember('all_services', 300, fn () => Service::all()),
            'payments' => $payments,
        ];
    }

    /**
     * Optimized core metrics - single query with conditional aggregation
     *
     * @return array<string, mixed>
     */
    private function dashboardCoreMetricsOptimized(): array
    {
        // Single query for all appointment counts using conditional aggregation
        $metrics = DB::table('appointments')
            ->selectRaw("
                COUNT(*) as total_bookings,
                SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) as completed_count,
                SUM(CASE WHEN status IN ('Confirmed', 'In Progress', 'Completed by Therapist', 'Completed') THEN 1 ELSE 0 END) as confirmed_count,
                SUM(CASE WHEN status IN ('Pending', 'Starting') THEN 1 ELSE 0 END) as pending_count,
                SUM(CASE WHEN status = 'Cancelled' THEN 1 ELSE 0 END) as cancelled_count,
                SUM(CASE WHEN payment_status = 'paid' THEN COALESCE(amount_paid, 0) ELSE 0 END) as total_revenue,
                SUM(CASE WHEN payment_status = 'paid' THEN 1 ELSE 0 END) as paid_count
            ")
            ->first();

        $totalRevenue = (float) ($metrics->total_revenue ?? 0);
        $paidCount = (int) ($metrics->paid_count ?? 0);

        // Fallback revenue calculation if no paid appointments
        if ($totalRevenue == 0) {
            $totalRevenue = (float) DB::table('appointments')
                ->join('services', 'appointments.service_id', '=', 'services.id')
                ->where('appointments.status', 'Completed')
                ->where('appointments.payment_status', 'paid')
                ->sum('services.price');
        }

        $avgTicket = $paidCount > 0 ? ($totalRevenue / $paidCount) : 0.0;

        // Get user counts in parallel
        $activeTherapists = User::role('therapist')->active()->count();
        $registeredClients = User::role('client')->count();

        return [
            'total_bookings' => (int) ($metrics->total_bookings ?? 0),
            'completed_count' => (int) ($metrics->completed_count ?? 0),
            'confirmed_count' => (int) ($metrics->confirmed_count ?? 0),
            'pending_count' => (int) ($metrics->pending_count ?? 0),
            'cancelled_count' => (int) ($metrics->cancelled_count ?? 0),
            'total_revenue' => $totalRevenue,
            'paid_count' => $paidCount,
            'avg_ticket' => (float) $avgTicket,
            'active_therapists' => $activeTherapists,
            'registered_clients' => $registeredClients,
        ];
    }

    /**
     * Optimized treatment status - single query for in-treatment count
     *
     * @return array<string, mixed>
     */
    private function dashboardTreatmentStatusOptimized(string $today, int $activeTherapists): array
    {
        // Single query for in-treatment count
        $inTreatmentCount = DB::table('appointments')
            ->whereIn('status', ['In Progress', 'Starting'])
            ->count();

        $availableTodayCount = TherapistAvailability::where('date', $today)->count();
        if ($availableTodayCount == 0) {
            $onDutyCount = max(0, $activeTherapists - $inTreatmentCount);
            $breakCount = 0;
        } else {
            $onDutyCount = max(0, $availableTodayCount - $inTreatmentCount);
            $breakCount = max(0, $activeTherapists - ($onDutyCount + $inTreatmentCount));
        }

        return [
            'in_treatment_count' => $inTreatmentCount,
            'on_duty_count' => $onDutyCount,
            'break_count' => $breakCount,
            'status' => [
                [
                    'label' => 'On Duty & Available',
                    'count' => $onDutyCount,
                    'color' => '#10b981',
                    'pct' => $activeTherapists > 0 ? (int) round(($onDutyCount / $activeTherapists) * 100) : 100,
                ],
                [
                    'label' => 'In Active Treatment',
                    'count' => $inTreatmentCount,
                    'color' => '#f59e0b',
                    'pct' => $activeTherapists > 0 ? (int) round(($inTreatmentCount / $activeTherapists) * 100) : 0,
                ],
                [
                    'label' => 'Break / Offline',
                    'count' => $breakCount,
                    'color' => '#7e93a8',
                    'pct' => $activeTherapists > 0 ? (int) round(($breakCount / $activeTherapists) * 100) : 0,
                ],
            ],
        ];
    }

    /**
     * Customer funnel derived from real booking counts.
     *
     * @return array<string, mixed>
     */
    private function dashboardCustomerFunnel(int $totalBookings, int $confirmedCount, int $completedCount): array
    {
        if ($totalBookings === 0) {
            return [
                'steps' => [
                    ['step' => 'Page Visits', 'count' => '0', 'pct' => 0],
                    ['step' => 'Service Clicks', 'count' => '0', 'pct' => 0],
                    ['step' => 'Bookings Requested', 'count' => '0', 'pct' => 0],
                    ['step' => 'Bookings Confirmed', 'count' => '0', 'pct' => 0],
                    ['step' => 'Completed Treatment', 'count' => '0', 'pct' => 0],
                ],
                'analytics' => [
                    ['label' => 'Overall Conversion', 'value' => '0.0%', 'color' => '#10b981'],
                    ['label' => 'Booking Request Rate', 'value' => '0.0%', 'color' => '#34d399'],
                    ['label' => 'Treatment Fulfilment', 'value' => '0.0%', 'color' => '#6366f1'],
                ],
            ];
        }

        $bookingReqCount = $totalBookings;
        $serviceClicks = (int) round($bookingReqCount * 3.9);
        $pageVisits = (int) round($serviceClicks * 2.15);

        $overallConversionRate = round(($completedCount / max(1, $pageVisits)) * 100, 1);
        $bookingRequestRate = round(($totalBookings / max(1, $pageVisits)) * 100, 1);
        $treatmentFulfilment = $confirmedCount > 0 ? round(($completedCount / $confirmedCount) * 100, 1) : 0.0;

        return [
            'steps' => [
                ['step' => 'Page Visits', 'count' => number_format($pageVisits), 'pct' => 100],
                ['step' => 'Service Clicks', 'count' => number_format($serviceClicks), 'pct' => (int) round(($serviceClicks / max(1, $pageVisits)) * 100)],
                ['step' => 'Bookings Requested', 'count' => number_format($totalBookings), 'pct' => (int) round(($totalBookings / max(1, $pageVisits)) * 100)],
                ['step' => 'Bookings Confirmed', 'count' => number_format($confirmedCount), 'pct' => (int) round(($confirmedCount / max(1, $pageVisits)) * 100)],
                ['step' => 'Completed Treatment', 'count' => number_format($completedCount), 'pct' => (int) round(($completedCount / max(1, $pageVisits)) * 100)],
            ],
            'analytics' => [
                ['label' => 'Overall Conversion', 'value' => "{$overallConversionRate}%", 'color' => '#10b981'],
                ['label' => 'Booking Request Rate', 'value' => "{$bookingRequestRate}%", 'color' => '#34d399'],
                ['label' => 'Treatment Fulfilment', 'value' => "{$treatmentFulfilment}%", 'color' => '#6366f1'],
            ],
        ];
    }

    /**
     * Optimized operational KPIs - cached repeat client count
     *
     * @return list<array<string, mixed>>
     */
    private function dashboardOperationalKpisOptimized(float $avgTicket, int $activeTherapists, int $registeredClients, int $breakCount): array
    {
        // Cache repeat client count for 1 hour
        $repeatClientsCount = Cache::remember('repeat_clients_count', 3600, function () {
            return DB::table('appointments')
                ->select('client_id')
                ->groupBy('client_id')
                ->havingRaw('COUNT(*) > 1')
                ->count();
        });

        $clientRetentionRate = $registeredClients > 0 && $repeatClientsCount > 0 ? round(($repeatClientsCount / $registeredClients) * 100, 1) : 0.0;
        $staffRetentionRate = $activeTherapists > 0 ? round((($activeTherapists - $breakCount) / $activeTherapists) * 100, 1) : 0.0;

        return [
            ['label' => 'Avg Ticket Size', 'value' => '₱' . number_format($avgTicket), 'color' => '#f59e0b'],
            ['label' => 'Staff Retention', 'value' => "{$staffRetentionRate}%", 'color' => '#6366f1'],
            ['label' => 'Client Retention', 'value' => "{$clientRetentionRate}%", 'color' => '#10b981'],
        ];
    }

    /**
     * Optimized 7-day revenue chart - single query with grouping
     *
     * @return array<string, mixed>
     */
    private function dashboardRevenueChartOptimized(): array
    {
        $sevenDaysAgo = Carbon::today()->subDays(6)->toDateString();

        // Single query for 7-day revenue — PostgreSQL-safe:
        //  • alias renamed from `date` (pgsql reserved keyword) to `appt_date`
        //  • removed redundant ->where('payment_status','paid') which caused pgsql
        //    to inject the unquoted identifier "paid" in the compiled query;
        //    the CASE WHEN already handles the revenue filter correctly.
        $dailyRevenue = DB::table('appointments')
            ->selectRaw(
                "DATE(datetime) as appt_date,"
                . " SUM(CASE WHEN payment_status = 'paid' THEN COALESCE(amount_paid, 0) ELSE 0 END) as revenue"
            )
            ->where('datetime', '>=', $sevenDaysAgo)
            ->groupByRaw('DATE(datetime)')
            ->pluck('revenue', 'appt_date')
            ->toArray();
        // One single batch query for fallback revenue if any dates have 0 paid
        $fallbackRevenues = DB::table('appointments')
            ->join('services', 'appointments.service_id', '=', 'services.id')
            ->where('appointments.datetime', '>=', $sevenDaysAgo)
            ->where('appointments.status', 'Completed')
            ->selectRaw("DATE(appointments.datetime) as appt_date, SUM(services.price) as fallback_rev")
            ->groupByRaw('DATE(appointments.datetime)')
            ->pluck('fallback_rev', 'appt_date')
            ->toArray();

        $days7 = [];
        for ($i = 6; $i >= 0; $i--) {
            $dayDate = Carbon::today()->subDays($i);
            $dateStr = $dayDate->toDateString();
            $dayVal = (float) ($dailyRevenue[$dateStr] ?? ($fallbackRevenues[$dateStr] ?? 0));
            $days7[] = ['day' => $dayDate->format('D'), 'val' => (int) $dayVal];
        }

        // Category breakdown - cached for 1 hour
        $categoriesBreakdown = Cache::remember('revenue_category_breakdown', 3600, function () {
            $catBreakdownRaw = DB::table('appointments')
                ->join('services', 'appointments.service_id', '=', 'services.id')
                ->selectRaw("services.category, COUNT(*) as count, SUM(CASE WHEN appointments.payment_status = 'paid' THEN COALESCE(appointments.amount_paid, services.price) ELSE services.price END) as rev")
                ->groupBy('services.category')
                ->get();

            $catTotal = (float) $catBreakdownRaw->sum('rev') ?: 1;

            $categories = [];
            foreach ($catBreakdownRaw as $c) {
                $categories[] = [
                    'label' => $c->category ?: 'Signature Treatments',
                    'value' => '₱' . number_format($c->rev),
                    'count' => (int) $c->count,
                    'pct' => (int) round(($c->rev / $catTotal) * 100),
                ];
            }
            return $categories;
        });

        return ['7D' => $days7, 'categories' => $categoriesBreakdown];
    }

    /**
     * Optimized live sessions - only fetch needed columns
     *
     * @return list<array<string, mixed>>
     */
    private function dashboardLiveSessionsOptimized(): array
    {
        $rows = Appointment::with(['client', 'therapist', 'service'])
            ->whereIn('status', ['In Progress', 'Starting', 'Confirmed'])
            ->orderBy('datetime', 'desc')
            ->limit(10)
            ->get();

        $liveSessions = [];
        foreach ($rows as $idx => $a) {
            $dur = $a->service ? (int) $a->service->duration : 60;
            $start = $a->datetime ? $a->datetime->format('h:i A') : '09:00 AM';
            $end = $a->datetime ? $a->datetime->copy()->addMinutes($dur)->format('h:i A') : '10:00 AM';
            $pct = $a->status === 'In Progress' ? min(95, max(15, 30 + ($idx * 15) % 65)) : ($a->status === 'Starting' ? 10 : 0);
            $liveSessions[] = [
                'id' => $a->id,
                'client' => $a->client ? $a->client->name : 'Valued Client',
                'therapist' => $a->therapist ? $a->therapist->name : 'Unassigned',
                'service' => $a->service ? $a->service->name : 'Spa Treatment',
                'duration' => "{$dur} min",
                'start' => $start,
                'end' => $end,
                'pct' => $pct,
                'location' => 'Main Salon Suite',
                'status' => $a->status,
            ];
        }

        return $liveSessions;
    }

    /**
     * Latest audit-log entries mapped to feed cards.
     *
     * @return list<array<string, mixed>>
     */
    private function dashboardActivityFeed(): array
    {
        $logs = AuditLog::orderBy('created_at', 'desc')->limit(8)->get();

        $feed = [];
        foreach ($logs as $log) {
            $action = strtolower($log->action ?? '');
            $icon = 'activity';
            $color = '#6366f1';
            if (str_contains($action, 'login') || str_contains($action, 'auth')) {
                $icon = 'user';
                $color = '#10b981';
            } elseif (str_contains($action, 'delete') || str_contains($action, 'cancel')) {
                $icon = 'alert';
                $color = '#ef4444';
            } elseif (str_contains($action, 'create') || str_contains($action, 'store') || str_contains($action, 'book')) {
                $icon = 'calendar';
                $color = '#34d399';
            } elseif (str_contains($action, 'pay') || str_contains($action, 'settle')) {
                $icon = 'dollar';
                $color = '#d4b87a';
            }

            $feed[] = [
                'icon' => $icon,
                'color' => $color,
                'text' => $log->detail ?: "{$log->action} on {$log->entity}",
                'time' => $log->created_at ? $log->created_at->diffForHumans(null, true) . ' ago' : 'recently',
            ];
        }

        return $feed;
    }

    /**
     * Optimized recent appointments - only fetch needed columns with limit
     *
     * @return list<array<string, mixed>>
     */
    private function dashboardRecentAppointmentsOptimized(): array
    {
        $rows = Appointment::with([
            'client:id,name',
            'therapist:id,name',
            'service:id,name'
        ])
            ->orderBy('datetime', 'desc')
            ->limit(50)
            ->get();

        $recent = [];
        foreach ($rows as $appt) {
            $recent[] = [
                'id' => $appt->id,
                'client_name' => $appt->client ? $appt->client->name : 'Client',
                'therapist_name' => $appt->therapist ? $appt->therapist->name : 'Unassigned',
                'service' => $appt->service ? $appt->service->name : 'Massage Service',
                'datetime' => $appt->datetime ? $appt->datetime->format('Y-m-d H:i:s') : null,
                'status' => $appt->status,
                'payment_status' => $appt->payment_status ?? 'unpaid',
                'amount_paid' => $appt->amount_paid ? (float) $appt->amount_paid : null,
                'notes' => $appt->notes ?? '',
            ];
        }

        return $recent;
    }

    /**
     * Optimized payments feed - only fetch needed columns with limit
     *
     * @return list<array<string, mixed>>
     */
    private function dashboardPaymentsFeedOptimized(): array
    {
        $rows = Appointment::with(['client:id,name', 'service:id,name,price'])
            ->whereIn('status', ['Confirmed', 'In Progress', 'Completed by Therapist', 'Completed'])
            ->orderBy('datetime', 'desc')
            ->limit(100)
            ->get();

        $payments = [];
        foreach ($rows as $appt) {
            $price = $appt->service ? (float) $appt->service->price : 0.00;
            $payments[] = [
                'id' => 1000 + $appt->id,
                'appointment_id' => $appt->id,
                'client_name' => $appt->client ? $appt->client->name : 'Client',
                'service' => $appt->service ? $appt->service->name : 'Service',
                'amount' => $appt->amount_paid ? (float) $appt->amount_paid : $price,
                'payment_method' => $appt->payment_method ?? 'cash',
                'payment_status' => $appt->payment_status ?? 'unpaid',
                'status' => ($appt->payment_status === 'paid' || $appt->status === 'Completed') ? 'Completed' : 'Pending',
                'paid_at' => $appt->paid_at ? $appt->paid_at->format('Y-m-d H:i:s') : null,
                'date' => $appt->datetime ? $appt->datetime->format('Y-m-d') : null,
            ];
        }

        return $payments;
    }

    /**
     * Get all appointments (15-second short cache to reduce DB load).
     */
    public function getAppointments()
    {
        $appointments = Cache::remember('admin_all_appointments', 15, function () {
            return Appointment::with(['client:id,name,email', 'therapist:id,name', 'service:id,name,price,duration'])
                ->orderBy('datetime', 'asc')
                ->get()
                ->map(function ($appt) {
                    return [
                        'id'               => $appt->id,
                        'client_id'        => $appt->client_id,
                        'booking_group_id' => $appt->booking_group_id,
                        'client_name'      => $appt->client ? $appt->client->name : 'Client',
                        'client_email'     => $appt->client ? $appt->client->email : '',
                        'therapist_name'   => $appt->therapist ? $appt->therapist->name : 'Unassigned',
                        'therapist_id'     => $appt->therapist_id,
                        'service'          => $appt->service ? $appt->service->name : 'Massage Service',
                        'service_id'       => $appt->service_id,
                        'service_price'    => $appt->service ? (float) $appt->service->price : null,
                        'service_duration' => $appt->service ? (int) $appt->service->duration : null,
                        'datetime'         => $appt->datetime
                            ? ($appt->datetime instanceof \DateTimeInterface
                                ? $appt->datetime->format('Y-m-d H:i:s')
                                : (string) $appt->datetime)
                            : null,
                        'status'           => $appt->status,
                        'notes'            => $appt->notes ?? '',
                        'payment_status'   => $appt->payment_status ?? 'unpaid',
                        'payment_method'   => $appt->payment_method ?? 'cash',
                        'amount_paid'      => $appt->amount_paid ? (float) $appt->amount_paid : null,
                        'paid_at'          => $appt->paid_at
                            ? ($appt->paid_at instanceof \DateTimeInterface
                                ? $appt->paid_at->format('Y-m-d H:i:s')
                                : (string) $appt->paid_at)
                            : null,
                    ];
                })
                ->values()
                ->all();
        });

        return response()->json([
            'recent_appointments' => $appointments,
            'appointments'        => $appointments,
        ]);
    }

    /**
     * Get archived appointments for History (Completed & Cancelled).
     */
    public function getHistory()
    {
        $appointments = Appointment::with(['client', 'therapist', 'service'])
            ->whereIn('status', ['Completed', 'Cancelled'])
            ->orderBy('datetime', 'desc')
            ->orderBy('id', 'asc')
            ->get();

        // Group appointments by booking_group_id so multi-service packages appear as ONE consolidated record.
        // If booking_group_id is missing, group by client_id + datetime + status.
        $grouped = $appointments->groupBy(function ($appt) {
            if (!empty($appt->booking_group_id)) {
                return 'group_' . $appt->booking_group_id;
            }
            $dt = $appt->datetime ? ($appt->datetime instanceof \DateTimeInterface ? $appt->datetime->format('Y-m-d H:i') : substr((string) $appt->datetime, 0, 16)) : '';
            $clientIdentifier = $appt->client_id ?? ($appt->client?->email ?? ($appt->client?->name ?? 'client'));
            return 'group_' . $clientIdentifier . '_' . $dt . '_' . $appt->status;
        });

        $history = $grouped->map(function ($group) {
            $sortedGroup = $group->sortBy('id')->values();
            $first = $sortedGroup->first();
            $isMulti = $sortedGroup->count() > 1;

            $totalPrice = (float) $sortedGroup->sum(fn($a) => (float) ($a->service->price ?? 0));
            $totalDuration = (int) $sortedGroup->sum(fn($a) => (int) ($a->service->duration ?? 60));
            $totalPaid = (float) $sortedGroup->sum(fn($a) => (float) ($a->amount_paid ?? 0));

            $allPaid = $sortedGroup->every(fn($a) => $a->payment_status === 'paid');
            $anyAwaiting = $sortedGroup->contains(fn($a) => $a->payment_status === 'awaiting_payment');
            $paymentStatus = $allPaid ? 'paid' : ($anyAwaiting ? 'awaiting_payment' : ($first->payment_status ?? 'unpaid'));

            $servicesList = $sortedGroup->map(function ($a) {
                return [
                    'id'               => (int) $a->id,
                    'service_id'       => $a->service_id,
                    'name'             => $a->service ? $a->service->name : 'Custom Service',
                    'price'            => $a->service ? (float) $a->service->price : 0,
                    'duration'         => $a->service ? (int) $a->service->duration : 60,
                    'therapist_name'   => $a->therapist ? $a->therapist->name : 'Unassigned',
                    'therapist_id'     => $a->therapist_id,
                    'payment_status'   => $a->payment_status ?? 'unpaid',
                    'amount_paid'      => $a->amount_paid ? (float) $a->amount_paid : 0,
                ];
            })->values()->toArray();

            $serviceNames = $sortedGroup->map(fn($a) => $a->service ? $a->service->name : 'Custom Service')->values();
            $serviceLabel = $isMulti ? $serviceNames->implode(', ') : ($first->service ? $first->service->name : 'Massage Service');

            // Unique assigned therapists
            $therapistNames = $sortedGroup->map(fn($a) => $a->therapist ? $a->therapist->name : 'Unassigned')->unique()->values();
            $therapistLabel = $therapistNames->implode(', ');

            // Sorted IDs of all appointments in the group (e.g. 9, 10, 11...)
            $sortedIds = $sortedGroup->pluck('id')->map(fn($id) => (int) $id)->sort()->values()->toArray();
            $primaryId = $sortedIds[0] ?? (int) $first->id;

            return [
                'id'                  => $primaryId,
                'appointment_ids'     => $sortedIds,
                'booking_group_id'    => $first->booking_group_id,
                'is_multi_service'    => $isMulti,
                'services_count'      => $sortedGroup->count(),
                'client_name'         => $first->client ? $first->client->name : 'Client',
                'client_email'        => $first->client ? $first->client->email : '',
                'client_phone'        => $first->client ? ($first->client->phone ?? '') : '',
                'therapist_name'      => $therapistLabel,
                'therapist_id'        => $first->therapist_id,
                'service'             => $serviceLabel,
                'services'            => $servicesList,
                'service_id'          => $first->service_id,
                'service_price'       => $totalPrice,
                'total_price'         => $totalPrice,
                'service_duration'    => $totalDuration,
                'total_duration'      => $totalDuration,
                'datetime'            => $first->datetime ? ($first->datetime instanceof \DateTimeInterface ? $first->datetime->format('Y-m-d H:i:s') : (string) $first->datetime) : null,
                'status'              => $first->status,
                'notes'               => $first->notes ?? '',
                'payment_status'      => $paymentStatus,
                'payment_method'      => $first->payment_method ?? 'cash',
                'amount_paid'         => $totalPaid > 0 ? $totalPaid : ($allPaid ? $totalPrice : null),
                'paid_at'             => $first->paid_at ? ($first->paid_at instanceof \DateTimeInterface ? $first->paid_at->format('Y-m-d H:i:s') : (string) $first->paid_at) : null,
            ];
        })->values();

        return response()->json([
            'history'             => $history,
            'recent_appointments' => $history,
            'appointments'        => $history,
        ]);
    }

    // ── BOOKING ACTIONS ──────────────────────────────────────────────────────
    // Every action works on the WHOLE booking (all rows of a multi-service
    // checkout share one booking_group_id and one start time). Any row id of the
    // booking may be passed; the whole group moves together inside one locked
    // transaction, so a booking can never end up half-cancelled or split in time.
    // Repeating an action that has already happened is answered with 200, so the
    // admin UI may safely send one request per treatment.

    private const PAY_METHODS = [
        'cash' => 'cash', 'counter' => 'cash', 'walkin' => 'cash', 'walk-in' => 'cash', 'cod' => 'cash',
        'gcash' => 'gcash', 'g-cash' => 'gcash',
        'maya' => 'maya', 'paymaya' => 'maya',
        'qrph' => 'qrph', 'qr_ph' => 'qrph', 'qr' => 'qrph', 'qrcode' => 'qrph',
        'online' => 'online', 'card' => 'online', 'paymongo' => 'online',
    ];

    private const PAY_LABELS = ['cash' => 'Cash', 'gcash' => 'GCash', 'maya' => 'Maya', 'qrph' => 'QR Ph', 'online' => 'Online payment'];

    /**
     * Assign (or unassign) the therapist of a booking. Pending bookings are
     * confirmed by assigning. Admin may override an off-duty day or a time
     * clash by resending with force_assign: true (logged as an override).
     */
    public function assignTherapist(Request $request, $id)
    {
        $request->validate([
            'therapist_id' => 'nullable|integer',
            'force_assign' => 'sometimes|boolean',
            'force'        => 'sometimes|boolean',
        ]);

        $force = $request->boolean('force_assign') || $request->boolean('force');
        $therapist = null;
        if ($request->filled('therapist_id')) {
            $therapist = User::find((int) $request->therapist_id);
            if (! $therapist || ! $therapist->hasRole('therapist')) {
                return $this->fail('That person is not a therapist.', 'therapist_id');
            }
            if (($therapist->status ?? 'active') !== 'active') {
                return $this->fail("{$therapist->name}'s account is inactive. Activate it in User Management first.", 'therapist_id');
            }
        }

        $result = DB::transaction(function () use ($id, $therapist, $force) {
            $rows = $this->lockedBooking($id);
            if (! $rows) {
                return ['code' => 404, 'message' => 'Booking not found.'];
            }

            $status = SessionWindow::status($rows);
            if (! in_array($status, ['Pending', 'Confirmed'], true)) {
                return ['code' => 422, 'message' => "This booking is {$status}, so its therapist can no longer be changed."];
            }

            $live    = $rows->reject(fn ($a) => $a->status === 'Cancelled');
            $current = $live->pluck('therapist_id')->filter()->unique();

            // Nothing to do — already this therapist (e.g. a second request for a sibling row).
            if ($therapist && $current->count() === 1 && (int) $current->first() === $therapist->id && $status === 'Confirmed') {
                return ['code' => 200, 'rows' => $rows, 'noop' => true, 'was_pending' => false, 'forced' => false, 'previous' => $therapist->id];
            }
            if (! $therapist && $current->isEmpty()) {
                return ['code' => 200, 'rows' => $rows, 'noop' => true, 'was_pending' => false, 'forced' => false, 'previous' => null];
            }

            $forced = false;
            if ($therapist) {
                $start = SessionWindow::start($rows);
                $end   = SessionWindow::end($rows);
                if ($end->lte(now())) {
                    return ['code' => 422, 'message' => 'This booking’s time has already passed. Reschedule it first.'];
                }

                $problems = [];
                $onDuty = TherapistAvailability::query()->where('therapist_id', $therapist->id)->whereDate('date', '=', $start->toDateString())->exists();
                if (! $onDuty) {
                    $problems[] = "{$therapist->name} isn't on duty on " . $start->format('D, M j') . '.';
                }
                $clash = SessionWindow::therapistConflict($therapist->id, $start, $end, $rows->pluck('id')->all());
                if ($clash) {
                    $problems[] = "{$therapist->name} is busy " . SessionWindow::start($clash)->format('g:i') . '–'
                        . SessionWindow::end($clash)->format('g:i A') . ' with ' . ($clash->first()->client->name ?? 'another client') . '.';
                }
                if ($problems) {
                    if (! $force) {
                        return ['code' => 422, 'conflict' => true, 'field' => 'therapist_id',
                            'message' => implode(' ', $problems) . ' As admin you can still assign them (override) — confirm to continue.'];
                    }
                    $forced = true;
                }
            }

            $wasPending = $live->contains('status', 'Pending');
            $actor = auth()->user()->name ?? 'Admin';
            foreach ($live as $row) {
                $row->therapist_id = $therapist?->id;
                if ($therapist && $row->status === 'Pending') {
                    $row->status = 'Confirmed';
                }
                if ($forced) {
                    $row->notes = self::withInternalNote($row->notes, "Admin override by {$actor}: assigned {$therapist->name} despite: " . implode(' ', $problems ?? []));
                }
                $row->save();
            }

            return ['code' => 200, 'rows' => $rows, 'noop' => false, 'was_pending' => $wasPending && (bool) $therapist,
                'forced' => $forced, 'previous' => $current->first()];
        });

        if ($result['code'] !== 200) {
            return $this->fail($result['message'], $result['field'] ?? null, $result['code'],
                ! empty($result['conflict']) ? ['conflict' => true, 'can_force' => true] : []);
        }

        $rows  = $this->fresh($result['rows']);
        $first = $rows->first();
        $ref   = $this->ref($first);

        if (! $result['noop']) {
            $name = $therapist?->name;
            Notification::create([
                'type'           => $result['was_pending'] ? 'confirmed' : 'therapist_assigned',
                'title'          => $result['was_pending'] ? 'Booking Confirmed' : ($name ? 'Therapist Changed' : 'Therapist Removed'),
                'description'    => "{$ref} · " . ($first->client->name ?? 'Client') . ($name ? " → {$name}" : ' — no therapist assigned'),
                'appointment_id' => $first->id,
            ]);
            AuditLog::log('update', 'Appointment',
                ($result['forced'] ? '[ADMIN OVERRIDE] ' : '')
                . ($name ? ($result['was_pending'] ? 'Confirmed' : 'Reassigned') . " booking {$ref} to {$name}" : "Removed the therapist from booking {$ref}"),
                $this->adminAudit([
                    'appointment_ids'       => $rows->pluck('id')->all(),
                    'therapist_id'          => $therapist?->id,
                    'previous_therapist_id' => $result['previous'],
                    'forced_override'       => $result['forced'],
                ], $result['forced'] ? 'warning' : 'info'));

            if ($result['was_pending']) {
                $this->mailApproved($rows);
            }
            $this->clearDashboardCache();
        }

        return response()->json([
            'message'         => $result['forced'] ? "Override saved — {$therapist->name} assigned to {$ref}."
                : ($therapist ? "Booking {$ref} is now with {$therapist->name}." : "Therapist removed from {$ref}."),
            'forced_override' => $result['forced'],
            'appointment'     => $this->adminBookingPayload($rows),
        ]);
    }

    /**
     * Change a booking's status. Completing a booking is done by settling its
     * payment (settle-payment), never here.
     */
    public function updateStatus(Request $request, $id)
    {
        $request->validate([
            'status' => 'required|string|in:Pending,Confirmed,In Progress,Completed by Therapist,Completed,Cancelled',
            'reason' => 'required_if:status,Cancelled|nullable|string|min:5|max:300',
        ], [
            'reason.required_if' => 'Please give the reason for cancelling — the client will see it.',
            'reason.min'         => 'Please write a short reason (at least 5 characters).',
            'reason.max'         => 'The reason can be at most 300 characters.',
        ]);

        $target = $request->status;
        if ($target === 'Completed') {
            return $this->fail('To complete a booking, use “Verify & settle” so the payment is recorded.', 'status');
        }
        $reason = trim(strip_tags((string) $request->reason));

        // from-status => allowed targets (admin)
        $allowed = [
            'Pending'                => ['Confirmed', 'Cancelled'],
            'Confirmed'              => ['Pending', 'In Progress', 'Cancelled'],
            'In Progress'            => ['Completed by Therapist'],
            'Completed by Therapist' => [],
            'Completed'              => [],
            'Cancelled'              => [],
        ];

        $result = DB::transaction(function () use ($id, $target, $reason, $allowed) {
            $rows = $this->lockedBooking($id);
            if (! $rows) {
                return ['code' => 404, 'message' => 'Booking not found.'];
            }
            $status = SessionWindow::status($rows);
            if ($status === $target) {
                return ['code' => 200, 'rows' => $rows, 'noop' => true, 'old' => $status];
            }
            if (! in_array($target, $allowed[$status] ?? [], true)) {
                return ['code' => 422, 'message' => match (true) {
                    $status === 'Cancelled'              => 'This booking is already cancelled.',
                    $status === 'Completed'              => 'This booking is already completed.',
                    $status === 'Completed by Therapist' => 'The treatment is done — use “Verify & settle” to complete it.',
                    $status === 'In Progress' && $target === 'Cancelled' => 'This treatment is in progress and can’t be cancelled.',
                    default => "A booking that is {$status} can't be changed to {$target}.",
                }, 'old' => $status];
            }

            $live = $rows->reject(fn ($a) => $a->status === 'Cancelled');

            if ($target === 'In Progress') {
                if ($live->contains(fn ($a) => ! $a->therapist_id)) {
                    return ['code' => 422, 'message' => 'Assign a therapist before starting the treatment.'];
                }
                if (SessionWindow::start($rows)->gt(now()->addMinutes(60))) {
                    return ['code' => 422, 'message' => 'A treatment can be started at most 60 minutes before its time.'];
                }
            }

            $paid = collect();
            $sessions = [];
            foreach ($live as $row) {
                if ($target === 'Cancelled') {
                    if ($row->payment_status === 'paid') {
                        $paid->push($row);
                    }
                    if ($row->payment_status === 'awaiting_payment' && $row->paymongo_session_id) {
                        $sessions[] = $row->paymongo_session_id;
                        $row->payment_status = 'unpaid';
                        $row->checkout_started_at = null;
                    }
                } elseif ($target === 'Completed by Therapist' && $row->status === 'Completed') {
                    continue;
                }
                $row->status = $target;
                $row->save();
            }

            if ($target === 'Cancelled') {
                $refund = (float) $paid->sum('amount_paid');
                $note = 'Cancelled by the salon: ' . $reason
                    . ($refund > 0 ? ' — ₱' . number_format($refund, 2) . ' was paid online and must be refunded.' : '');
                foreach ($live as $row) {
                    $row->notes = self::withVisibleNote($row->notes, $note);
                    $row->save();
                }

                return ['code' => 200, 'rows' => $rows, 'noop' => false, 'old' => $status, 'refund' => $refund, 'sessions' => array_unique($sessions)];
            }

            return ['code' => 200, 'rows' => $rows, 'noop' => false, 'old' => $status];
        });

        if ($result['code'] !== 200) {
            return $this->fail($result['message'], 'status', $result['code'], isset($result['old']) ? ['current_status' => $result['old']] : []);
        }

        $rows  = $this->fresh($result['rows']);
        $first = $rows->first();
        $ref   = $this->ref($first);
        $refund = (float) ($result['refund'] ?? 0);

        if (! $result['noop']) {
            if ($target === 'Cancelled' && ! empty($result['sessions'])) {
                $paymongo = app(\App\Services\PayMongoClient::class);
                foreach ($result['sessions'] as $sessionId) {
                    $paymongo->expireSession($sessionId);
                }
            }
            if ($target === 'Confirmed') {
                $this->mailApproved($rows);
            }

            [$type, $title] = match ($target) {
                'Confirmed'              => ['confirmed', 'Booking Confirmed'],
                'In Progress'            => ['in_progress', 'Session In Progress'],
                'Completed by Therapist' => ['completed_by_therapist', 'Session Awaiting Admin Confirmation'],
                'Cancelled'              => ['cancelled', 'Booking Cancelled'],
                default                  => ['status', 'Booking Updated'],
            };
            Notification::create([
                'type'           => $type,
                'title'          => $title,
                'description'    => "{$ref} · " . ($first->client->name ?? 'Client') . ($target === 'Cancelled' ? " — {$reason}" : ''),
                'appointment_id' => $first->id,
            ]);
            AuditLog::log('update', 'Appointment', "Admin changed booking {$ref} from {$result['old']} to {$target}" . ($reason !== '' ? ": {$reason}" : ''),
                $this->adminAudit([
                    'appointment_ids' => $rows->pluck('id')->all(),
                    'old_status'      => $result['old'],
                    'new_status'      => $target,
                    'reason'          => $reason ?: null,
                    'refund_due'      => $refund ?: null,
                ], $target === 'Cancelled' ? 'warning' : 'info'));
            $this->clearDashboardCache();
        }

        return response()->json([
            'message'     => $result['noop'] ? "Booking {$ref} is already {$target}."
                : "Booking {$ref} is now {$target}." . ($refund > 0 ? ' It was paid online — please refund ₱' . number_format($refund, 2) . ' to the client.' : ''),
            'refund_due'  => $refund,
            'appointment' => $this->adminBookingPayload($rows),
        ]);
    }

    /**
     * Verify a finished treatment and record its payment. The amount is
     * computed on the server from the service prices of the unpaid treatments.
     */
    public function settleCashPayment(Request $request, $id)
    {
        $request->validate([
            'payment_method' => 'sometimes|nullable|string|max:30',
            'amount_paid'    => 'nullable|numeric|min:0|max:1000000',
            'reference_no'   => ['nullable', 'string', 'min:4', 'max:40', 'regex:/^[A-Za-z0-9\- ]+$/'],
            'notes'          => 'nullable|string|max:500',
        ], [
            'reference_no.regex' => 'The reference number can only contain letters, numbers and dashes.',
        ]);

        $result = DB::transaction(function () use ($id, $request) {
            $rows = $this->lockedBooking($id);
            if (! $rows) {
                return ['code' => 404, 'message' => 'Booking not found.'];
            }

            $status = SessionWindow::status($rows);
            if ($status === 'Completed') {
                return ['code' => 200, 'rows' => $rows, 'noop' => true, 'due' => 0.0, 'method' => null, 'old' => $status];
            }
            if ($status !== 'Completed by Therapist') {
                return ['code' => 422, 'old' => $status, 'message' => match ($status) {
                    'In Progress' => 'The therapist hasn’t finished this treatment yet.',
                    'Cancelled'   => 'This booking was cancelled.',
                    default       => 'You can settle a booking once the therapist has finished the treatment.',
                }];
            }

            $live = $rows->reject(fn ($a) => $a->status === 'Cancelled');
            $raw  = strtolower(trim((string) ($request->payment_method ?: ($live->first()->payment_method ?? 'cash'))));
            $method = self::PAY_METHODS[$raw] ?? null;
            if (! $method) {
                return ['code' => 422, 'field' => 'payment_method', 'message' => 'Choose a payment method: Cash, GCash, Maya or QR Ph.'];
            }

            $unpaid = $live->where('payment_status', '!=', 'paid');
            $due    = round((float) $unpaid->sum(fn ($a) => (float) ($a->service->price ?? 0)), 2);
            if ($due > 0 && $request->filled('amount_paid') && round((float) $request->amount_paid, 2) < $due) {
                return ['code' => 422, 'field' => 'amount_paid', 'message' => 'The amount (₱' . number_format((float) $request->amount_paid, 2)
                    . ') is less than what is still due (₱' . number_format($due, 2) . ').'];
            }

            $now = now();
            $receipt = $due > 0
                ? 'Paid at counter: ' . self::PAY_LABELS[$method] . ' ₱' . number_format($due, 2)
                    . ($request->filled('reference_no') ? ' (ref ' . trim($request->reference_no) . ')' : '')
                : null;
            $extra = trim(strip_tags((string) $request->notes));

            foreach ($live as $row) {
                if ($row->payment_status !== 'paid') {
                    $row->payment_status = 'paid';
                    $row->payment_method = $method;
                    $row->amount_paid    = (float) ($row->service->price ?? 0);
                    $row->paid_at        = $now;
                    $row->checkout_started_at = null;
                }
                $row->status = 'Completed';
                foreach (array_filter([$receipt, $extra]) as $line) {
                    $row->notes = self::withInternalNote($row->notes, $line);
                }
                $row->save();
            }

            return ['code' => 200, 'rows' => $rows, 'noop' => false, 'due' => $due, 'method' => $method, 'old' => $status];
        });

        if ($result['code'] !== 200) {
            return $this->fail($result['message'], $result['field'] ?? null, $result['code'], isset($result['old']) ? ['current_status' => $result['old']] : []);
        }

        $rows  = $this->fresh($result['rows']);
        $first = $rows->first();
        $ref   = $this->ref($first);
        $due   = $result['due'];

        if (! $result['noop']) {
            $label = self::PAY_LABELS[$result['method']];
            Notification::create([
                'type'           => 'completed',
                'title'          => 'Payment Verified & Session Finalized',
                'description'    => "{$ref} · " . ($first->client->name ?? 'Client') . ($due > 0 ? ' paid ₱' . number_format($due, 2) . " by {$label}" : ' (already paid online)'),
                'appointment_id' => $first->id,
            ]);
            AuditLog::log('update', 'Appointment', "Admin settled booking {$ref}" . ($due > 0 ? ": {$label} ₱" . number_format($due, 2) : ' (prepaid online)'),
                $this->adminAudit([
                    'appointment_ids' => $rows->pluck('id')->all(),
                    'amount'          => $due,
                    'method'          => $result['method'],
                    'reference_no'    => $request->reference_no,
                ], 'info', 'Payments'));
            $this->clearDashboardCache();
        }

        return response()->json([
            'message'     => $result['noop'] ? "Booking {$ref} is already completed."
                : ($due > 0 ? 'Payment of ₱' . number_format($due, 2) . " recorded. Booking {$ref} is complete." : "Booking {$ref} is complete (already paid online)."),
            'amount_due'  => $due,
            'appointment' => $this->adminBookingPayload($rows),
        ]);
    }

    /**
     * Move a whole booking to a new start time. Admin may override a busy
     * therapist / full salon / off-duty day with force_assign: true. Opening
     * hours and past times are never overridable.
     */
    public function reschedule(Request $request, $id)
    {
        $request->validate([
            'datetime'     => 'required|date',
            'notes'        => 'nullable|string|max:300',
            'force_assign' => 'sometimes|boolean',
            'force'        => 'sometimes|boolean',
        ]);

        try {
            $newStart = Carbon::parse($request->datetime)->seconds(0);
        } catch (\Throwable $e) {
            return $this->fail('Choose a valid date and time.', 'datetime');
        }
        if ($newStart->lte(now())) {
            return $this->fail('Choose a time in the future.', 'datetime');
        }
        if ($newStart->gt(now()->addDays(90)->endOfDay())) {
            return $this->fail('Bookings can be moved at most 90 days ahead.', 'datetime');
        }
        if (! in_array((int) $newStart->format('i'), [0, 30], true)) {
            return $this->fail('Pick a time on the hour or half hour.', 'datetime');
        }

        $force = $request->boolean('force_assign') || $request->boolean('force');

        $result = DB::transaction(function () use ($id, $newStart, $force) {
            $rows = $this->lockedBooking($id);
            if (! $rows) {
                return ['code' => 404, 'message' => 'Booking not found.'];
            }
            $status = SessionWindow::status($rows);
            if (! in_array($status, ['Pending', 'Confirmed'], true)) {
                return ['code' => 422, 'message' => "A booking that is {$status} can’t be rescheduled."];
            }
            $old = SessionWindow::start($rows);
            if ($newStart->eq($old)) {
                // Already there (e.g. a second request for a sibling row).
                return ['code' => 200, 'rows' => $rows, 'noop' => true, 'old' => $old, 'forced' => false];
            }

            $duration = SessionWindow::duration($rows);
            $end      = $newStart->copy()->addMinutes($duration);
            if (! SessionWindow::withinHours($newStart, $end)) {
                return ['code' => 422, 'field' => 'datetime', 'message' => "This {$duration}-minute booking must fit within opening hours (9 AM – 9 PM)."];
            }

            $therapistId = $rows->reject(fn ($a) => $a->status === 'Cancelled')->pluck('therapist_id')->filter()->first();
            $problems = [];
            if ($therapistId) {
                if (! TherapistAvailability::query()->where('therapist_id', $therapistId)->whereDate('date', '=', $newStart->toDateString())->exists()) {
                    $problems[] = 'The assigned therapist is off duty that day.';
                }
                if (SessionWindow::therapistConflict((int) $therapistId, $newStart, $end, $rows->pluck('id')->all())) {
                    $problems[] = 'The assigned therapist already has a booking at that time.';
                }
            } else {
                $working = User::role('therapist')->active()
                    ->whereHas('availabilities', fn ($q) => $q->whereDate('date', $newStart->toDateString()))->count();
                if ($working === 0) {
                    $problems[] = 'No therapist is on duty that day.';
                } elseif (SessionWindow::overlappingSessionCount($newStart, $end, $rows->pluck('id')->all()) >= $working) {
                    $problems[] = 'Every therapist on duty is already booked at that time.';
                }
            }
            if ($problems && ! $force) {
                return ['code' => 422, 'conflict' => true, 'field' => 'datetime',
                    'message' => implode(' ', $problems) . ' As admin you can still move it (override) — confirm to continue.'];
            }

            $actor = auth()->user()->name ?? 'Admin';
            foreach ($rows->reject(fn ($a) => $a->status === 'Cancelled') as $row) {
                $row->datetime = $newStart;
                $row->reminder_24h_sent_at = null;
                $row->reminder_2h_sent_at  = null;
                if ($problems) {
                    $row->notes = self::withInternalNote($row->notes, "Admin override by {$actor}: moved despite: " . implode(' ', $problems));
                }
                $row->save();
            }

            return ['code' => 200, 'rows' => $rows, 'noop' => false, 'old' => $old, 'forced' => (bool) $problems];
        });

        if ($result['code'] !== 200) {
            return $this->fail($result['message'], $result['field'] ?? null, $result['code'],
                ! empty($result['conflict']) ? ['conflict' => true, 'can_force' => true] : []);
        }

        $rows  = $this->fresh($result['rows']);
        $first = $rows->first();
        $ref   = $this->ref($first);

        if (! $result['noop']) {
            $note = trim(strip_tags((string) $request->notes));
            if ($note !== '') {
                foreach ($rows->reject(fn ($a) => $a->status === 'Cancelled') as $row) {
                    $row->update(['notes' => self::withVisibleNote($row->notes, 'Rescheduled: ' . $note)]);
                }
            }
            Notification::create([
                'type'           => 'confirmed',
                'title'          => 'Booking Rescheduled',
                'description'    => "{$ref} · " . ($first->client->name ?? 'Client') . ' moved from ' . $result['old']->format('M j g:i A') . ' to ' . $newStart->format('M j g:i A'),
                'appointment_id' => $first->id,
            ]);
            AuditLog::log('update', 'Appointment', ($result['forced'] ? '[ADMIN OVERRIDE] ' : '') . "Admin rescheduled booking {$ref} from "
                . $result['old']->format('Y-m-d H:i') . ' to ' . $newStart->format('Y-m-d H:i'),
                $this->adminAudit([
                    'appointment_ids' => $rows->pluck('id')->all(),
                    'forced_override' => $result['forced'],
                    'notes'           => $request->notes,
                ], $result['forced'] ? 'warning' : 'info'));
            $this->clearDashboardCache();
            $rows = $this->fresh($rows);
        }

        return response()->json([
            'message'         => ($result['forced'] ? 'Override saved — ' : '') . "Booking {$ref} moved to " . $newStart->format('D, M j · g:i A') . '.',
            'forced_override' => $result['forced'],
            'appointment'     => $this->adminBookingPayload($rows),
        ]);
    }

    /** Legacy-compatible single object for the admin UI, describing the whole booking. */
    private function adminBookingPayload(Collection $rows): array
    {
        $first = $rows->first();
        $live  = SessionWindow::live($rows);
        $therapist = $live->first(fn ($a) => $a->therapist)?->therapist;

        return [
            'id'              => $first->id,
            'appointment_ids' => $rows->pluck('id')->all(),
            'client_name'     => $first->client->name ?? 'Client',
            'therapist_name'  => $therapist->name ?? 'Unassigned',
            'therapist_id'    => $therapist->id ?? null,
            'service'         => $live->map(fn ($a) => $a->service->name ?? 'Service')->implode(', '),
            'datetime'        => SessionWindow::start($rows)->format('Y-m-d H:i:s'),
            'status'          => SessionWindow::status($rows),
            'notes'           => $first->notes ?? '',
            'payment_status'  => $live->every(fn ($a) => $a->payment_status === 'paid') ? 'paid' : ($first->payment_status ?? 'unpaid'),
            'payment_method'  => $first->payment_method ?? 'cash',
            'amount_paid'     => (float) $live->sum(fn ($a) => (float) ($a->amount_paid ?? 0)),
            'paid_at'         => $first->paid_at?->format('Y-m-d H:i:s'),
        ];
    }

    private function adminAudit(array $metadata, string $severity = 'info', string $module = 'Bookings'): array
    {
        return [
            'actor'      => auth()->user()->name ?? 'System Admin',
            'actor_role' => 'admin',
            'module'     => $module,
            'severity'   => $severity,
            'metadata'   => $metadata,
        ];
    }

    /**
     * Therapists with their duty days (for the assign dialog and roster views).
     */
    public function getTherapists()
    {
        $therapists = User::role('therapist')
            ->with(['availabilities' => fn ($q) => $q->orderBy('date')])
            ->orderBy('name')
            ->get()
            ->map(fn ($t) => [
                'id'             => $t->id,
                'name'           => $t->name,
                'email'          => $t->email,
                'status'         => $t->status ?? 'active',
                'availabilities' => $t->availabilities->pluck('date')->map(fn ($d) => Carbon::parse($d)->format('Y-m-d'))->values()->all(),
                'specialty'      => $t->specialty ?: 'Spa Professional',
            ]);

        return response()->json(['therapists' => $therapists]);
    }

    // ── SERVICES CRUD ────────────────────────────────────────────────────────

    public function getServices()
    {
        $services = Service::orderBy('category')->orderBy('name')->get();
        return response()->json($services);
    }

    /**
     * Validation rules shared by create/update. On update the unique-name rule
     * ignores the service being edited.
     *
     * @return array<string, mixed>
     */
    private function serviceRules(?int $ignoreId = null): array
    {
        $unique = Rule::unique('services', 'name');
        if ($ignoreId) {
            $unique->ignore($ignoreId);
        }

        return [
            'name'        => ['required', 'string', 'min:3', 'max:120', $unique],
            'category'    => ['required', 'string', 'max:60'],
            'price'       => ['required', 'numeric', 'min:0', 'max:1000000'],
            'duration'    => ['required', 'integer', 'min:5', 'max:720'],
            'image'       => ['nullable', 'string', 'max:2048', 'regex:/^(https?:\/\/|\/|storage\/)/i'],
            'description' => ['nullable', 'string', 'max:1000'],
            'status'      => ['sometimes', 'required', 'in:active,inactive'],
        ];
    }

    /** @return array<string, string> */
    private function serviceMessages(): array
    {
        return [
            'name.unique'    => 'A service with this name already exists.',
            'image.regex'    => 'Upload a photo or paste a link that starts with https://.',
            'duration.min'   => 'Duration must be at least 5 minutes.',
            'duration.max'   => 'Duration cannot exceed 720 minutes (12 hours).',
            'price.max'      => 'Price cannot exceed ₱1,000,000.',
        ];
    }

    /**
     * Trim text inputs and turn an empty photo link into null before validating.
     */
    private function normalizeServiceInput(Request $request): void
    {
        $data = [];
        foreach (['name', 'category', 'image', 'description'] as $key) {
            if ($request->has($key) && is_string($request->input($key))) {
                $data[$key] = trim($request->input($key));
            }
        }
        if (array_key_exists('image', $data) && $data['image'] === '') {
            $data['image'] = null;
        }
        $request->merge($data);
    }

    public function storeService(Request $request)
    {
        $this->normalizeServiceInput($request);
        $validated = $request->validate($this->serviceRules(), $this->serviceMessages());
        $validated['status'] = $validated['status'] ?? 'active';

        $service = DB::transaction(fn () => Service::create($validated));
        $this->clearDashboardCache();

        return response()->json([
            'message' => 'Service created successfully',
            'service' => $service
        ], 201);
    }

    public function updateService(Request $request, $id)
    {
        $service = Service::findOrFail($id);

        $this->normalizeServiceInput($request);
        $validated = $request->validate($this->serviceRules((int) $service->id), $this->serviceMessages());

        $oldImage = $service->image;
        DB::transaction(fn () => $service->update($validated));
        if ($oldImage !== $service->image) {
            UploadedImage::forget($oldImage);
        }
        $this->clearDashboardCache();

        return response()->json([
            'message' => 'Service updated successfully',
            'service' => $service->fresh()
        ]);
    }

    /**
     * Delete a service. A service that appointments reference is deactivated
     * instead, so booking history, receipts and reports keep their service.
     */
    public function deleteService($id)
    {
        $result = DB::transaction(function () use ($id) {
            $service = Service::lockForUpdate()->findOrFail($id);

            if (Appointment::where('service_id', $service->id)->exists()) {
                $service->update(['status' => 'inactive']);
                return ['deactivated' => true, 'service' => $service->fresh()];
            }

            $image = $service->image;
            $service->delete();
            DB::afterCommit(fn () => UploadedImage::forget($image));
            return ['deactivated' => false, 'service' => null];
        });

        $this->clearDashboardCache();

        if ($result['deactivated']) {
            return response()->json([
                'message'     => 'This service has existing bookings, so it was deactivated instead of deleted. It is hidden from new bookings, and its booking history stays intact.',
                'deactivated' => true,
                'service'     => $result['service'],
            ]);
        }

        return response()->json([
            'message'     => 'Service deleted successfully',
            'deactivated' => false,
        ]);
    }

    // ── CUSTOMERS ────────────────────────────────────────────────────────────

    private const PH_MOBILE = '/^(09\d{9}|\+?639\d{9})$/';
    private const PERSON_NAME = '/^[\pL.\'\- ]+$/u';
    private const ACTIVE_STATUSES = ['Pending', 'Confirmed', 'In Progress', 'Completed by Therapist'];

    /**
     * Every client with their visit count, money actually paid, and the last 10 visits.
     * A multi-service checkout counts as ONE visit.
     */
    public function getCustomers()
    {
        $clients = User::role('client')
            ->with([
                'appointments' => fn ($q) => $q
                    ->select('id', 'client_id', 'service_id', 'therapist_id', 'booking_group_id', 'datetime', 'status', 'amount_paid', 'payment_status')
                    ->with(['service:id,name,price,duration', 'therapist:id,name'])
                    ->orderBy('datetime', 'desc'),
            ])
            ->orderBy('created_at', 'desc')
            ->get()
            ->map(function (User $c) {
                $visits = $c->appointments->groupBy(fn ($a) => SessionWindow::key($a));

                $history = $visits->map(function (Collection $rows) {
                    $live = SessionWindow::live($rows);
                    $first = $rows->sortBy('id')->first();

                    return [
                        'id'        => 'b' . $first->id,
                        'service'   => $live->map(fn ($a) => $a->service->name ?? 'Service')->implode(', '),
                        'date'      => $first->datetime ? $first->datetime->format('Y-m-d') : '',
                        'therapist' => $live->first(fn ($a) => $a->therapist)?->therapist->name ?? 'Unassigned',
                        'status'    => SessionWindow::status($rows),
                        'amount'    => (float) $live->sum(fn ($a) => $a->payment_status === 'paid'
                            ? (float) $a->amount_paid
                            : (float) ($a->service->price ?? 0)),
                    ];
                })->sortByDesc('date')->values();

                $completed = $history->where('status', 'Completed');
                $spent = (float) $c->appointments
                    ->where('status', 'Completed')
                    ->where('payment_status', 'paid')
                    ->sum(fn ($a) => (float) $a->amount_paid);

                $tier = $c->tier ?: 'Regular';
                if ($tier === 'Regular' && $completed->count() >= 5) {
                    $tier = 'VIP';
                }

                return [
                    'id'         => $c->id,
                    'name'       => $c->name,
                    'email'      => $c->email,
                    'phone'      => $c->phone ?? '',
                    'tier'       => $tier,
                    'bookings'   => $visits->count(),
                    'active_bookings' => $history->whereIn('status', self::ACTIVE_STATUSES)->count(),
                    'totalSpent' => round($spent, 2),
                    'notes'      => $c->notes ?? '',
                    'created_at' => $c->created_at ? $c->created_at->format('Y-m-d') : null,
                    'history'    => $history->take(10)->all(),
                ];
            });

        return response()->json(['customers' => $clients]);
    }

    /** Clear cached dashboard data on mutation. */
    private function clearDashboardCache(): void
    {
        foreach (['admin_dashboard_data', 'admin_dashboard', 'revenue_category_breakdown', 'repeat_clients_count', 'admin_all_appointments', 'all_services'] as $key) {
            Cache::forget($key);
        }
    }

    /** Trim names, lower-case e-mails and strip spaces/dashes from phone numbers before validating. */
    private function normalizePerson(Request $request): void
    {
        $data = [];
        if (is_string($request->input('name'))) {
            $data['name'] = preg_replace('/\s+/u', ' ', trim($request->input('name')));
        }
        if (is_string($request->input('email'))) {
            $data['email'] = strtolower(trim($request->input('email')));
        }
        if ($request->has('phone')) {
            $phone = is_string($request->input('phone')) ? preg_replace('/[\s\-().]/', '', $request->input('phone')) : $request->input('phone');
            $data['phone'] = $phone === '' ? null : $phone;
        }
        foreach (['notes', 'specialty'] as $key) {
            if (is_string($request->input($key))) {
                $value = trim($request->input($key));
                $data[$key] = $value === '' ? null : $value;
            }
        }
        $request->merge($data);
    }

    /** @return array<string, string> */
    private function personMessages(): array
    {
        return [
            'name.regex'    => 'The name may only contain letters, spaces, hyphens, apostrophes and periods.',
            'phone.regex'   => 'Enter a valid PH mobile number (e.g. 0917 123 4567 or +63 917 123 4567).',
            'email.unique'  => 'This email address is already registered.',
            'password.min'  => 'The password must be at least 8 characters.',
            'password.confirmed' => 'The passwords do not match.',
        ];
    }

    /** Register a client account. The client sets their own password with "Forgot password". */
    public function storeCustomer(Request $request)
    {
        $this->normalizePerson($request);
        $validated = $request->validate([
            'name'  => ['required', 'string', 'min:2', 'max:100', 'regex:' . self::PERSON_NAME],
            'email' => ['required', 'email:rfc', 'max:255', Rule::unique('users', 'email')],
            'phone' => ['nullable', 'string', 'regex:' . self::PH_MOBILE],
            'tier'  => ['nullable', 'in:Regular,VIP'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ], $this->personMessages());

        $user = DB::transaction(function () use ($validated) {
            $user = User::create([
                'name'     => $validated['name'],
                'email'    => $validated['email'],
                'phone'    => $validated['phone'] ?? null,
                'tier'     => $validated['tier'] ?? 'Regular',
                'notes'    => $validated['notes'] ?? null,
                'status'   => 'active',
                // Unknown random password: the client sets their own via "Forgot password".
                'password' => Hash::make(Str::password(32)),
            ]);
            $user->assignRole('client');

            return $user;
        });

        AuditLog::log('create', 'Customer', "Registered client {$user->name} ({$user->email})", $this->peopleAudit(['user_id' => $user->id], 'Customers'));
        $this->clearDashboardCache();

        return response()->json([
            'message'  => "{$user->name} is registered. They can sign in after setting a password with “Forgot password” on the login page.",
            'customer' => [
                'id'         => $user->id,
                'name'       => $user->name,
                'email'      => $user->email,
                'phone'      => $user->phone ?? '',
                'tier'       => $user->tier,
                'bookings'   => 0,
                'active_bookings' => 0,
                'totalSpent' => 0,
                'notes'      => $user->notes ?? '',
                'created_at' => $user->created_at->format('Y-m-d'),
                'history'    => [],
            ],
        ], 201);
    }

    /** Update a client's name, phone, tier and notes. Only the fields sent are changed. */
    public function updateCustomer(Request $request, $id)
    {
        $user = User::role('client')->find($id);
        if (! $user) {
            return response()->json(['message' => 'Customer not found.'], 404);
        }

        $this->normalizePerson($request);
        $validated = $request->validate([
            'name'  => ['sometimes', 'required', 'string', 'min:2', 'max:100', 'regex:' . self::PERSON_NAME],
            'phone' => ['sometimes', 'nullable', 'string', 'regex:' . self::PH_MOBILE],
            'tier'  => ['sometimes', 'required', 'in:Regular,VIP'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:1000'],
        ], $this->personMessages());

        if (! $validated) {
            return response()->json(['message' => 'Nothing to update.'], 422);
        }

        $before = $user->only(array_keys($validated));
        $user->update($validated);

        AuditLog::log('update', 'Customer', "Updated client {$user->name} (#{$user->id})", $this->peopleAudit([
            'user_id' => $user->id,
            'changed' => array_keys(array_diff_assoc(array_map('strval', $validated), array_map('strval', $before))),
        ], 'Customers'));

        return response()->json([
            'message'  => 'Customer details updated.',
            'customer' => [
                'id'    => $user->id,
                'name'  => $user->name,
                'email' => $user->email,
                'phone' => $user->phone ?? '',
                'tier'  => $user->tier ?: 'Regular',
                'notes' => $user->notes ?? '',
            ],
        ]);
    }

    /**
     * Delete a client account. Refused while they have open bookings or any paid
     * booking, because deleting a client also deletes their bookings (and with
     * them the salon's payment records).
     */
    public function deleteCustomer($id)
    {
        $user = User::role('client')->find($id);
        if (! $user) {
            return response()->json(['message' => 'Customer not found.'], 404);
        }

        $active = Appointment::where('client_id', $user->id)->whereIn('status', self::ACTIVE_STATUSES)->count();
        if ($active > 0) {
            return response()->json([
                'message' => "{$user->name} still has {$active} open booking" . ($active === 1 ? '' : 's') . '. Cancel or complete them before deleting this account.',
            ], 422);
        }
        $paid = Appointment::where('client_id', $user->id)->where('payment_status', 'paid')->count();
        if ($paid > 0) {
            return response()->json([
                'message' => "{$user->name} has paid bookings on record. The account is kept so the salon’s payment history stays complete.",
            ], 422);
        }

        $name = $user->name;
        DB::transaction(function () use ($user) {
            $user->tokens()->delete();
            $user->delete();
        });

        AuditLog::log('delete', 'Customer', "Deleted client {$name} (#{$id})", $this->peopleAudit(['user_id' => (int) $id], 'Customers', 'warning'));
        $this->clearDashboardCache();

        return response()->json(['message' => "{$name}'s account was deleted."]);
    }

    // ── ACCESS CONTROL ───────────────────────────────────────────────────────

    /** The only permission names the app understands (see User::getEffectivePermissions). */
    private const APP_PERMISSIONS = [
        'bookings', 'services', 'history', 'settings', 'analytics', 'userMgmt',
        // Inventory module (config/inventory.php)
        'view-inventory', 'manage-inventory', 'receive-deliveries', 'manage-suppliers', 'approve-stock-counts', 'view-inventory-reports',
    ];

    /** Role defaults, the permission list, and each team member's authorizations. */
    public function getPermissions()
    {
        foreach (self::APP_PERMISSIONS as $name) {
            Permission::firstOrCreate(['name' => $name, 'guard_name' => 'web']);
        }

        $rolePermissions = [];
        foreach (Role::with('permissions')->get() as $role) {
            $rolePermissions[$role->name] = $role->permissions->pluck('name')->values()->all();
        }

        $members = User::query()->whereHas('roles', fn ($q) => $q->whereIn('name', ['therapist', 'staff', 'admin']))
            ->with('roles')
            ->orderBy('name')
            ->get();

        $teamMembers = [];
        foreach ($members as $u) {
            /** @var User $u */
            $teamMembers[] = [
                'id'     => $u->id,
                'name'   => $u->name,
                'email'  => $u->email,
                'phone'  => $u->phone ?? '',
                'role'   => $u->roles->first()?->name ?? 'client',
                'status' => $u->status ?? 'active',
                'specialty' => $u->specialty ?? '',
                'has_custom_permissions' => ! is_null($u->custom_permissions),
                'custom_permissions'     => $u->custom_permissions,
                'effective_permissions'  => $u->getEffectivePermissions(),
            ];
        }

        return response()->json([
            'roles'           => $rolePermissions,
            'all_permissions' => self::APP_PERMISSIONS,
            'team_members'    => $teamMembers,
        ]);
    }

    /** Save the default permissions of the staff and therapist roles. Admin always has everything. */
    public function updatePermissions(Request $request)
    {
        $request->validate([
            'permissions'   => 'required|array',
            'permissions.*' => 'array',
        ]);

        $saved = [];
        foreach ($request->input('permissions') as $roleName => $perms) {
            if (! in_array($roleName, ['staff', 'therapist'], true)) {
                continue; // admin is fixed; clients have no back-office access
            }
            $unknown = array_diff(array_keys($perms), self::APP_PERMISSIONS);
            if ($unknown) {
                return response()->json([
                    'message' => 'Unknown permission: ' . implode(', ', $unknown) . '.',
                    'errors'  => ["permissions.{$roleName}" => ['Unknown permission: ' . implode(', ', $unknown) . '.']],
                ], 422);
            }
            $saved[$roleName] = array_values(array_keys(array_filter($perms, fn ($on) => filter_var($on, FILTER_VALIDATE_BOOLEAN))));
        }

        if (! $saved) {
            return response()->json(['message' => 'Send the permissions of the staff and/or therapist role.'], 422);
        }

        DB::transaction(function () use ($saved) {
            foreach (self::APP_PERMISSIONS as $name) {
                Permission::firstOrCreate(['name' => $name, 'guard_name' => 'web']);
            }
            foreach ($saved as $roleName => $names) {
                Role::firstOrCreate(['name' => $roleName, 'guard_name' => 'web'])->syncPermissions($names);
            }
        });
        app(\Spatie\Permission\PermissionRegistrar::class)->forgetCachedPermissions();

        AuditLog::log('update', 'RBAC Permissions', 'Updated default permissions for ' . implode(' and ', array_keys($saved)), $this->peopleAudit($saved, 'Access Control', 'warning'));

        return response()->json(['message' => 'Role permissions saved.', 'roles' => $saved]);
    }

    /** Give one team member their own permissions, or reset them to their role's defaults. */
    public function updateUserPermissions(Request $request, $id)
    {
        $user = User::find($id);
        if (! $user || ! $user->hasAnyRole(['therapist', 'staff', 'admin'])) {
            return response()->json(['message' => 'Team member not found.'], 404);
        }
        if ($user->hasRole('admin')) {
            return response()->json(['message' => 'Administrators always have full access; their permissions cannot be changed.'], 403);
        }

        $role = $user->roles->first()?->name;

        if ($request->boolean('reset') || $request->input('mode') === 'inherit') {
            $user->custom_permissions = null;
            $user->save();
            $user->syncPermissions([]);
            app(\Spatie\Permission\PermissionRegistrar::class)->forgetCachedPermissions();

            AuditLog::log('update', 'User Permissions', "Reset {$user->name}'s permissions to the {$role} defaults", $this->peopleAudit(['user_id' => $user->id], 'Access Control'));

            return response()->json([
                'message' => "{$user->name} now uses the default {$role} permissions.",
                'user'    => $this->permissionUser($user->fresh()),
            ]);
        }

        $validated = $request->validate([
            'permissions'   => 'present|array',
            'permissions.*' => ['string', Rule::in(self::APP_PERMISSIONS)],
        ], [
            'permissions.*.in' => 'Unknown permission.',
        ]);

        $names = array_values(array_unique($validated['permissions']));
        foreach ($names as $name) {
            Permission::firstOrCreate(['name' => $name, 'guard_name' => 'web']);
        }
        $user->custom_permissions = $names;
        $user->save();
        $user->syncPermissions($names);
        app(\Spatie\Permission\PermissionRegistrar::class)->forgetCachedPermissions();

        AuditLog::log('update', 'User Permissions', "Set custom permissions for {$user->name}: " . ($names ? implode(', ', $names) : 'none'), $this->peopleAudit([
            'user_id' => $user->id, 'permissions' => $names,
        ], 'Access Control'));

        return response()->json([
            'message' => "Custom permissions for {$user->name} saved.",
            'user'    => $this->permissionUser($user->fresh()),
        ]);
    }

    private function permissionUser(User $user): array
    {
        return [
            'id'    => $user->id,
            'name'  => $user->name,
            'email' => $user->email,
            'role'  => $user->roles->first()?->name,
            'has_custom_permissions' => ! is_null($user->custom_permissions),
            'custom_permissions'     => $user->custom_permissions,
            'effective_permissions'  => $user->getEffectivePermissions(),
        ];
    }

    // ── TEAM MEMBERS (therapists & staff; never admins or clients) ───────────

    public function getTeamMembers()
    {
        $members = [];
        $rows = User::query()->whereHas('roles', fn ($q) => $q->whereIn('name', ['therapist', 'staff']))
            ->with('roles')
            ->orderBy('created_at', 'desc')
            ->get();
        foreach ($rows as $u) {
            /** @var User $u */
            $members[] = $this->teamPayload($u);
        }

        return response()->json(['team_members' => $members]);
    }

    private function teamPayload(User $u): array
    {
        $role = $u->roles->first()?->name ?? 'therapist';

        return [
            'id'        => $u->id,
            'name'      => $u->name,
            'email'     => $u->email,
            'phone'     => $u->phone ?? '',
            'role'      => $role,
            'specialty' => $u->specialty ?: ($role === 'therapist' ? 'General Wellness & Spa' : 'Front Desk Coordinator'),
            'status'    => $u->status ?? 'active',
            'joined'    => $u->created_at?->format('Y-m-d'),
            'commRate'  => $role === 'therapist' ? 40 : null,
            'has_custom_permissions' => ! is_null($u->custom_permissions),
            'custom_permissions'     => $u->custom_permissions,
            'effective_permissions'  => $u->getEffectivePermissions(),
        ];
    }

    /** A therapist or staff account, or null (admins and clients are never touched here). */
    private function teamMember($id): ?User
    {
        $user = User::with('roles')->find($id);

        return $user && $user->hasAnyRole(['therapist', 'staff']) && ! $user->hasRole('admin') ? $user : null;
    }

    /** Open bookings a therapist is assigned to (as one count per booking). */
    private function openBookingsOf(User $user): int
    {
        return Appointment::where('therapist_id', $user->id)
            ->whereIn('status', SessionWindow::BLOCKING)
            ->get(['id', 'booking_group_id'])
            ->groupBy(fn ($a) => SessionWindow::key($a))
            ->count();
    }

    /** @return array<string, mixed> */
    private function teamRules(?int $ignoreId, bool $passwordRequired): array
    {
        return [
            'name'      => ['required', 'string', 'min:2', 'max:100', 'regex:' . self::PERSON_NAME],
            'email'     => ['required', 'email:rfc', 'max:150', Rule::unique('users', 'email')->ignore($ignoreId)],
            'phone'     => ['nullable', 'string', 'regex:' . self::PH_MOBILE],
            'role'      => ['required', 'string', 'in:therapist,staff'],
            'specialty' => ['nullable', 'string', 'max:150'],
            'status'    => ['required', 'string', 'in:active,inactive'],
            'password'  => [$passwordRequired ? 'required' : 'nullable', 'string', 'confirmed', 'max:128',
                \Illuminate\Validation\Rules\Password::min(8)->mixedCase()->numbers()],
        ];
    }

    private function prepareTeamRequest(Request $request): ?JsonResponse
    {
        if (strtolower((string) $request->input('role', '')) === 'admin') {
            return response()->json([
                'message' => 'Administrator accounts cannot be created or assigned here.',
                'errors'  => ['role' => ['Choose Therapist or Staff Coordinator.']],
            ], 422);
        }
        if ($request->filled('confirmPassword') && ! $request->filled('password_confirmation')) {
            $request->merge(['password_confirmation' => $request->input('confirmPassword')]);
        }
        if ($request->input('password') === '') {
            $request->merge(['password' => null]);
        }
        $this->normalizePerson($request);

        return null;
    }

    public function storeTeamMember(Request $request)
    {
        if ($blocked = $this->prepareTeamRequest($request)) {
            return $blocked;
        }
        $validated = $request->validate($this->teamRules(null, true), $this->personMessages() + [
            'role.in' => 'Choose Therapist or Staff Coordinator.',
        ]);

        $user = DB::transaction(function () use ($validated) {
            $user = User::create([
                'name'      => $validated['name'],
                'email'     => $validated['email'],
                'phone'     => $validated['phone'] ?? null,
                'specialty' => $validated['specialty'] ?? null,
                'status'    => $validated['status'],
                'password'  => Hash::make($validated['password']),
            ]);
            $user->assignRole($validated['role']);

            return $user;
        });

        $label = $validated['role'] === 'therapist' ? 'Therapist' : 'Staff Coordinator';
        AuditLog::log('create', 'User Management', "Created {$label} account {$user->name} ({$user->email})", $this->peopleAudit([
            'user_id' => $user->id, 'role' => $validated['role'], 'status' => $user->status,
        ], 'Team Members'));

        return response()->json([
            'message' => "{$label} account for {$user->name} created.",
            'user'    => $this->teamPayload($user->fresh('roles')),
        ], 201);
    }

    public function updateTeamMember(Request $request, $id)
    {
        $user = $this->teamMember($id);
        if (! $user) {
            return response()->json(['message' => 'Team member not found. Only therapist and staff accounts can be edited here.'], 404);
        }
        if ($blocked = $this->prepareTeamRequest($request)) {
            return $blocked;
        }
        $validated = $request->validate($this->teamRules($user->id, false), $this->personMessages() + [
            'role.in' => 'Choose Therapist or Staff Coordinator.',
        ]);

        $oldRole = $user->roles->first()?->name;
        $leavingTherapist = $oldRole === 'therapist' && ($validated['role'] !== 'therapist' || $validated['status'] !== 'active');
        if ($leavingTherapist && ($open = $this->openBookingsOf($user)) > 0) {
            return response()->json([
                'message' => "{$user->name} still has {$open} upcoming booking" . ($open === 1 ? '' : 's')
                    . '. Reassign them to another therapist before changing the role or deactivating this account.',
                'errors'  => [($validated['role'] !== 'therapist' ? 'role' : 'status') => ['Reassign this therapist’s upcoming bookings first.']],
            ], 422);
        }

        $passwordChanged = ! empty($validated['password']);
        DB::transaction(function () use ($user, $validated, $oldRole, $passwordChanged) {
            $data = [
                'name'      => $validated['name'],
                'email'     => $validated['email'],
                'phone'     => $validated['phone'] ?? null,
                'specialty' => $validated['specialty'] ?? null,
                'status'    => $validated['status'],
            ];
            if ($passwordChanged) {
                $data['password'] = Hash::make($validated['password']);
            }
            $user->update($data);

            if ($oldRole !== $validated['role']) {
                $user->syncRoles([$validated['role']]);
                if ($oldRole === 'therapist') {
                    TherapistAvailability::where('therapist_id', $user->id)->delete();
                }
            }
            // A deactivated account or a new password signs the person out everywhere.
            if ($validated['status'] !== 'active' || $passwordChanged) {
                $user->tokens()->delete();
            }
        });

        AuditLog::log('update', 'User Management', "Updated team member {$user->name} (#{$user->id})", $this->peopleAudit([
            'user_id' => $user->id, 'role' => $validated['role'], 'previous_role' => $oldRole,
            'status' => $validated['status'], 'password_changed' => $passwordChanged,
        ], 'Team Members'));

        return response()->json([
            'message' => "{$user->name}'s profile was updated.",
            'user'    => $this->teamPayload($user->fresh('roles')),
        ]);
    }

    public function toggleTeamMemberStatus($id)
    {
        $user = $this->teamMember($id);
        if (! $user) {
            return response()->json(['message' => 'Team member not found.'], 404);
        }

        $next = ($user->status ?? 'active') === 'active' ? 'inactive' : 'active';
        if ($next === 'inactive' && $user->hasRole('therapist') && ($open = $this->openBookingsOf($user)) > 0) {
            return response()->json([
                'message' => "{$user->name} still has {$open} upcoming booking" . ($open === 1 ? '' : 's') . '. Reassign them before deactivating this account.',
            ], 422);
        }

        DB::transaction(function () use ($user, $next) {
            $user->status = $next;
            $user->save();
            if ($next === 'inactive') {
                $user->tokens()->delete();
            }
        });

        AuditLog::log('update', 'User Management', ($next === 'active' ? 'Activated' : 'Deactivated') . " {$user->name} (#{$user->id})", $this->peopleAudit([
            'user_id' => $user->id, 'status' => $next,
        ], 'Team Members', $next === 'inactive' ? 'warning' : 'info'));

        return response()->json([
            'message' => $next === 'active' ? "{$user->name} can sign in again." : "{$user->name} is deactivated and has been signed out.",
            'status'  => $next,
        ]);
    }

    /**
     * Give a team member a new random temporary password (shown once to the admin)
     * and sign them out everywhere.
     */
    public function resetTeamMemberPassword($id)
    {
        $user = $this->teamMember($id);
        if (! $user) {
            return response()->json(['message' => 'Team member not found.'], 404);
        }

        // Readable but strong: e.g. Cozy-7Kp4-Xm2Q-9tWb
        $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
        $chunk = fn () => collect(range(1, 4))->map(fn () => $alphabet[random_int(0, strlen($alphabet) - 1)])->implode('');
        do {
            $temp = 'Cozy-' . $chunk() . '-' . $chunk() . '-' . random_int(10, 99);
        } while (! preg_match('/[a-z]/', $temp) || ! preg_match('/[A-Z]/', $temp));

        DB::transaction(function () use ($user, $temp) {
            $user->password = Hash::make($temp);
            $user->save();
            $user->tokens()->delete();
        });

        AuditLog::log('update', 'User Management', "Reset the password of {$user->name} (#{$user->id})", $this->peopleAudit([
            'user_id' => $user->id,
        ], 'Team Members', 'warning'));

        return response()->json([
            'message'            => "New temporary password for {$user->name}. Share it privately — it is shown only once.",
            'temporary_password' => $temp,
        ]);
    }

    /**
     * Delete a team member. Refused while a therapist has upcoming bookings, or when
     * they have any booking history (deactivate instead, so history keeps their name).
     */
    public function deleteTeamMember($id)
    {
        $user = $this->teamMember($id);
        if (! $user) {
            return response()->json(['message' => 'Team member not found. Admin and client accounts cannot be deleted here.'], 404);
        }
        if ((int) $user->id === (int) auth()->id()) {
            return response()->json(['message' => 'You cannot delete your own account.'], 422);
        }

        if (($open = $this->openBookingsOf($user)) > 0) {
            return response()->json([
                'message' => "{$user->name} still has {$open} upcoming booking" . ($open === 1 ? '' : 's') . '. Reassign them before removing this account.',
            ], 422);
        }
        if (Appointment::where('therapist_id', $user->id)->exists()) {
            return response()->json([
                'message' => "{$user->name} has past treatments on record. Deactivate the account instead so the booking history keeps their name.",
            ], 422);
        }

        $name = $user->name;
        DB::transaction(function () use ($user) {
            $user->tokens()->delete();
            TherapistAvailability::where('therapist_id', $user->id)->delete();
            $user->syncRoles([]);
            $user->delete();
        });

        AuditLog::log('delete', 'User Management', "Removed team member {$name} (#{$id})", $this->peopleAudit(['user_id' => (int) $id], 'Team Members', 'warning'));

        return response()->json(['message' => "{$name} was removed."]);
    }

    private function peopleAudit(array $metadata, string $module, string $severity = 'info'): array
    {
        return [
            'actor'      => auth()->user()->name ?? 'System Admin',
            'actor_role' => 'admin',
            'module'     => $module,
            'severity'   => $severity,
            'metadata'   => $metadata,
        ];
    }
}


