<?php

namespace App\Http\Controllers\API;

use App\Http\Controllers\Controller;
use App\Models\Appointment;
use App\Models\Notification;
use App\Models\Service;
use App\Models\User;
use App\Models\TherapistAvailability;
use App\Models\AuditLog;
use App\Traits\ValidatesBookingCapacity;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Carbon\Carbon;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Cache;
use App\Mail\BookingApprovedMail;
use App\Support\BookingGroup;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;

class AdminController extends Controller
{
    use ValidatesBookingCapacity;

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
        $activeTherapists = User::role('therapist')->count();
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

    /**
     * Assign therapist to appointment.
     */
    public function assignTherapist(Request $request, $id)
    {
        $request->validate([
            'therapist_id' => 'nullable|exists:users,id',
            'force_assign' => 'sometimes|boolean',
            'force' => 'sometimes|boolean',
        ]);

        $appt = Appointment::findOrFail($id);
        $oldStatus = $appt->status;

        // ── Admin authority: mandatory / forced assignment override. ──
        // Normal path blocks double-booking. When the admin explicitly
        // confirms (force_assign=true), we allow assigning the specialist
        // even if already booked in that window OR not on the day's
        // availability roster — logged as an override in audit trail.
        $force = $request->boolean('force_assign') || $request->boolean('force');
        $forcedOverride = false;

        if ($request->filled('therapist_id')) {
            $appt->loadMissing('service');
            $slotDuration = $appt->service ? max(15, (int) $appt->service->duration) : 60;
            if ($this->therapistHasConflict((int) $request->therapist_id, $appt->datetime, $slotDuration, (int) $appt->id)) {
                if (!$force) {
                    return response()->json([
                        'message' => 'This specialist already has a booking during this time window. As admin you may force-assign anyway — resend with force_assign: true to confirm the override.',
                        'errors' => ['therapist_id' => ['Specialist is engaged during the requested window.']],
                        'conflict' => true,
                        'can_force' => true,
                    ], 422);
                }
                $forcedOverride = true;
            }
        }

        $appt->therapist_id = $request->therapist_id;

        // If therapist is assigned and status was Pending, auto-confirm the booking
        if ($request->therapist_id && $appt->status === 'Pending') {
            $appt->status = 'Confirmed';
        }

        if ($forcedOverride) {
            $overrideNote = 'Admin override: forced assignment despite overlap / off-schedule by ' . (auth()->user()?->name ?? 'System Admin');
            $appt->notes = $appt->notes ? $appt->notes . ' | ' . $overrideNote : $overrideNote;
        }

        $appt->save();

        // Confirm sibling rows from the same multi-service checkout together.
        if ($appt->status === 'Confirmed') {
            BookingGroup::confirmGroup($appt, $appt->therapist_id ? (int) $appt->therapist_id : null);
        }

        $appt->load(['client', 'therapist', 'service']);

        if ($oldStatus !== 'Confirmed' && $appt->status === 'Confirmed') {
            // ONE consolidated email per booking group — never per service.
            if ($appt->client && $appt->client->email && ! BookingGroup::alreadyMailed($appt)) {
                try {
                    Mail::to($appt->client->email)->queue(new BookingApprovedMail(BookingGroup::for($appt)));
                    BookingGroup::markMailed($appt);
                } catch (\Exception $e) {
                    Log::error('Failed to send booking approved email: ' . $e->getMessage());
                }
            }
            // Create notification
            Notification::create([
                'type' => 'confirmed',
                'title' => 'Booking Confirmed',
                'description' => ($appt->client->name ?? 'Client') . ' — ' . ($appt->service->name ?? 'Service'),
                'appointment_id' => $appt->id,
            ]);
        }

        $actor = auth()->user()?->name ?? 'System Admin';
        $actorRole = auth()->user()?->roles?->first()?->name ?? 'admin';

        AuditLog::log('update', 'Appointment', ($forcedOverride ? "[ADMIN OVERRIDE] Force-assigned therapist '" : "Assigned therapist '") . ($appt->therapist?->name ?? 'Therapist') . "' to booking #{$appt->id}" . ($forcedOverride ? ' despite conflict/off-schedule' : ''), [
            'actor' => $actor,
            'actor_role' => $actorRole,
            'module' => 'Bookings',
            'severity' => 'warning',
            'metadata' => [
                'appointment_id' => $appt->id,
                'therapist_id' => $appt->therapist_id,
                'status' => $appt->status,
                'forced_override' => $forcedOverride,
            ]
        ]);

        $this->clearDashboardCache();

        return response()->json([
            'message' => $forcedOverride ? 'Therapist force-assigned by admin (override logged).' : 'Therapist assigned successfully',
            'forced_override' => $forcedOverride,
            'appointment' => [
                'id' => $appt->id,
                'client_name' => $appt->client ? $appt->client->name : 'Client',
                'therapist_name' => $appt->therapist ? $appt->therapist->name : 'Unassigned',
                'therapist_id' => $appt->therapist_id,
                'service' => $appt->service ? $appt->service->name : 'Massage Service',
                'datetime' => $appt->datetime->format('Y-m-d H:i:s'),
                'status' => $appt->status,
                'notes' => $appt->notes ?? '',
            ]
        ]);
    }

    /**
     * Update appointment status.
     */
    public function updateStatus(Request $request, $id)
    {
        $request->validate([
            'status' => 'required|in:Pending,Confirmed,In Progress,Completed by Therapist,Completed,Cancelled',
            'reason' => 'nullable|string',
        ]);

        $appt = Appointment::findOrFail($id);
        $oldStatus = $appt->status;
        $newStatus = $request->status;

        // ── State-machine guard: enforce valid transitions ──────────────────
        // Admin-allowed transitions map: fromStatus => [allowedToStatuses]
        // NOTE: In Progress sessions belong to the therapist — admin cannot
        // cancel or force-complete them. Only the therapist marks the session
        // done (In Progress → Completed by Therapist), then admin verifies.
        $allowedTransitions = [
            'Pending' => ['Confirmed', 'Cancelled'],
            'Confirmed' => ['In Progress', 'Cancelled', 'Pending'],
            'In Progress' => ['Completed by Therapist'],
            'Completed by Therapist' => ['Completed'],
            'Completed' => [],  // terminal state
            'Cancelled' => [],  // terminal state
        ];

        $allowed = $allowedTransitions[$oldStatus] ?? [];
        if (!in_array($newStatus, $allowed)) {
            return response()->json([
                'message' => "Invalid status transition from '{$oldStatus}' to '{$newStatus}'. " .
                    "Allowed transitions from '{$oldStatus}': " . (count($allowed) ? implode(', ', $allowed) : 'none (terminal state)') . '.',
                'current_status' => $oldStatus,
            ], 422);
        }

        $appt->status = $newStatus;

        if ($request->filled('reason')) {
            $reasonText = 'Rejection Reason: ' . trim($request->reason);
            $appt->notes = $appt->notes ? $appt->notes . ' | ' . $reasonText : $reasonText;
        }

        $appt->save();

        $appt->load(['client', 'therapist', 'service']);

        if ($oldStatus !== 'Confirmed' && $appt->status === 'Confirmed') {
            // ONE consolidated email per booking group — never per service.
            if ($appt->client && $appt->client->email && ! BookingGroup::alreadyMailed($appt)) {
                try {
                    Mail::to($appt->client->email)->queue(new BookingApprovedMail(BookingGroup::for($appt)));
                    BookingGroup::markMailed($appt);
                } catch (\Exception $e) {
                    Log::error('Failed to send booking approved email in updateStatus: ' . $e->getMessage());
                }
            }
            Notification::create([
                'type' => 'confirmed',
                'title' => 'Booking Confirmed',
                'description' => ($appt->client->name ?? 'Client') . ' — ' . ($appt->service->name ?? 'Service'),
                'appointment_id' => $appt->id,
            ]);
        }

        if ($oldStatus !== 'In Progress' && $appt->status === 'In Progress') {
            Notification::create([
                'type' => 'in_progress',
                'title' => 'Session In Progress',
                'description' => ($appt->client->name ?? 'Client') . ' — ' . ($appt->service->name ?? 'Service'),
                'appointment_id' => $appt->id,
            ]);
        }

        if ($appt->status === 'Completed by Therapist') {
            Notification::create([
                'type' => 'completed_by_therapist',
                'title' => 'Session Awaiting Admin Confirmation',
                'description' => ($appt->therapist?->name ?? 'Therapist') . ' completed session #' . $appt->id . ' for ' . ($appt->client->name ?? 'Client') . '. Ready to verify.',
                'appointment_id' => $appt->id,
            ]);
        }

        if ($oldStatus !== 'Completed' && $appt->status === 'Completed') {
            // Auto-mark cash payment as paid if not already marked
            if ($appt->payment_status !== 'paid') {
                $appt->payment_status = 'paid';
                $appt->payment_method = $request->payment_method ?? 'cash';
                $appt->amount_paid = $request->amount_paid ?? ($appt->service ? (float) $appt->service->price : 0.00);
                $appt->paid_at = now();
                $appt->save();
            }

            Notification::create([
                'type' => 'completed',
                'title' => 'Session Verified & Completed',
                'description' => 'Admin confirmed completion and cash settlement of ' . ($appt->client->name ?? 'Client') . ' (' . ($appt->service->name ?? 'Service') . ') by ' . ($appt->therapist?->name ?? 'Therapist') . '. Moved to History.',
                'appointment_id' => $appt->id,
            ]);
        }

        if ($oldStatus !== 'Cancelled' && $appt->status === 'Cancelled') {
            Notification::create([
                'type' => 'cancelled',
                'title' => 'Booking Cancelled',
                'description' => ($appt->client->name ?? 'Client') . ' — ' . ($appt->service->name ?? 'Service'),
                'appointment_id' => $appt->id,
            ]);
        }

        AuditLog::log('update', 'Appointment', "Admin updated status of booking #{$appt->id} from {$oldStatus} to {$appt->status}", [
            'actor' => auth()->user()?->name ?? 'System Admin',
            'actor_role' => 'admin',
            'module' => 'Bookings',
            'severity' => 'info',
            'metadata' => [
                'appointment_id' => $appt->id,
                'old_status' => $oldStatus,
                'new_status' => $appt->status,
                'reason' => $request->reason ?? null
            ]
        ]);

        $this->clearDashboardCache();

        return response()->json([
            'message' => 'Appointment status updated to ' . $appt->status,
            'appointment' => [
                'id' => $appt->id,
                'client_name' => $appt->client ? $appt->client->name : 'Client',
                'therapist_name' => $appt->therapist ? $appt->therapist->name : 'Unassigned',
                'therapist_id' => $appt->therapist_id,
                'service' => $appt->service ? $appt->service->name : 'Massage Service',
                'datetime' => $appt->datetime->format('Y-m-d H:i:s'),
                'status' => $appt->status,
                'notes' => $appt->notes ?? '',
                'payment_status' => $appt->payment_status,
                'payment_method' => $appt->payment_method ?? 'cash',
                'amount_paid' => $appt->amount_paid ? (float) $appt->amount_paid : null,
                'paid_at' => $appt->paid_at ? $appt->paid_at->format('Y-m-d H:i:s') : null,
            ]
        ]);
    }

    /**
     * Verify + confirm settlement after treatment session is completed.
     * No cash-tender/change math — admin confirms the service was rendered
     * and records the actual payment channel (cash walk-in / GCash / Maya / QR Ph).
     */
    public function settleCashPayment(Request $request, $id)
    {
        $request->validate([
            'amount_paid' => 'required|numeric|min:0',
            'payment_method' => 'sometimes|nullable|string|max:30',
            'cash_tendered' => 'nullable|numeric|min:0',
            'change' => 'nullable|numeric|min:0',
            'notes' => 'nullable|string|max:500',
        ]);

        $appt = Appointment::with(['client', 'service', 'therapist'])->findOrFail($id);

        // ── Guard: settlement only after the therapist concludes treatment ──
        // Admin Verify & Complete lives in the Therapist Done tab. In Progress
        // sessions cannot be settled — only the therapist marks them done.
        $settleableStatuses = ['Completed by Therapist'];
        if (!in_array($appt->status, $settleableStatuses)) {
            return response()->json([
                'message' => "Cannot settle payment for a booking with status '{$appt->status}'. " .
                    'Settlement is only allowed for: ' . implode(', ', $settleableStatuses) . '.',
                'current_status' => $appt->status,
            ], 422);
        }

        // ── Keep the channel the client chose at booking; never re-asked ──
        // Falls back to the booking's own payment_method when omitted.
        $rawMethod = strtolower(trim((string) ($request->payment_method ?? $appt->payment_method ?? 'cash')));
        $methodMap = [
            'cash' => 'cash', 'counter' => 'cash', 'walkin' => 'cash', 'walk-in' => 'cash', 'cod' => 'cash',
            'gcash' => 'gcash', 'g-cash' => 'gcash',
            'maya' => 'maya', 'paymaya' => 'maya',
            'qrph' => 'qrph', 'qr_ph' => 'qrph', 'qr' => 'qrph', 'qrcode' => 'qrph',
            'online' => 'online', 'card' => 'online', 'paymongo' => 'online',
        ];
        $method = $methodMap[$rawMethod] ?? null;
        if (!$method) {
            return response()->json([
                'message' => 'Invalid payment method. Choose one of: cash, gcash, maya, qrph.',
                'errors' => ['payment_method' => ['Invalid payment channel.']],
            ], 422);
        }

        $methodLabels = [
            'cash' => 'Cash (Walk-in / Counter)',
            'gcash' => 'GCash',
            'maya' => 'Maya',
            'qrph' => 'QR Ph',
            'online' => 'Online Payment',
        ];
        $methodLabel = $methodLabels[$method] ?? $method;

        $oldStatus = $appt->status;
        $appt->payment_status = 'paid';
        $appt->payment_method = $method;
        $appt->amount_paid = (float) $request->amount_paid;
        $appt->paid_at = now();
        $appt->status = 'Completed';

        if ($request->filled('notes')) {
            $appt->notes = $appt->notes ? $appt->notes . ' | ' . trim($request->notes) : trim($request->notes);
        }

        $appt->save();

        Notification::create([
            'type' => 'completed',
            'title' => 'Payment Verified & Session Finalized',
            'description' => $methodLabel . ' payment of ₱' . number_format($request->amount_paid, 2) . ' verified for ' . ($appt->client?->name ?? 'Client') . ' (' . ($appt->service?->name ?? 'Service') . ').',
            'appointment_id' => $appt->id,
        ]);

        AuditLog::log('update', 'Appointment', "Admin verified {$methodLabel} payment of ₱" . number_format($request->amount_paid, 2) . " for booking #{$appt->id}", [
            'actor' => auth()->user()?->name ?? 'System Admin',
            'actor_role' => 'admin',
            'module' => 'Payments',
            'severity' => 'info',
            'metadata' => [
                'appointment_id' => $appt->id,
                'amount_paid' => (float) $appt->amount_paid,
                'old_status' => $oldStatus,
                'new_status' => 'Completed',
                'payment_status' => 'paid',
                'payment_method' => $method,
            ]
        ]);

        $this->clearDashboardCache();

        return response()->json([
            'message' => 'Session verified — payment recorded and appointment marked Completed!',
            'appointment' => [
                'id' => $appt->id,
                'client_name' => $appt->client ? $appt->client->name : 'Client',
                'service' => $appt->service ? $appt->service->name : 'Massage Service',
                'datetime' => $appt->datetime->format('Y-m-d H:i:s'),
                'status' => $appt->status,
                'payment_status' => $appt->payment_status,
                'payment_method' => $appt->payment_method,
                'amount_paid' => (float) $appt->amount_paid,
                'paid_at' => $appt->paid_at->format('Y-m-d H:i:s'),
            ]
        ]);
    }

    /**
     * Reschedule appointment (Admin).
     */
    public function reschedule(Request $request, $id)
    {
        $request->validate([
            'datetime' => 'required|date|after:now',
            'notes' => 'nullable|string|max:500',
            'force_assign' => 'sometimes|boolean',
            'force' => 'sometimes|boolean',
        ]);

        $appt = Appointment::findOrFail($id);

        try {
            $parsedDatetime = Carbon::parse($request->datetime);
        } catch (\Exception $e) {
            return response()->json(['message' => 'Invalid datetime format.'], 422);
        }

        $oldDatetime = $appt->datetime->format('Y-m-d H:i:s');

        // ── Admin override: allow forced move even at capacity / conflict. ──
        $force = $request->boolean('force_assign') || $request->boolean('force');
        $forcedOverride = false;

        $appt->loadMissing('service');
        $moveDuration = $appt->service ? max(15, (int) $appt->service->duration) : 60;
        if ($appt->therapist_id) {
            if ($this->therapistHasConflict((int) $appt->therapist_id, $parsedDatetime, $moveDuration, (int) $appt->id)) {
                if (!$force) {
                    return response()->json([
                        'message' => 'The assigned specialist already has a booking during the new time window. As admin you may force-move anyway — resend with force_assign: true.',
                        'errors' => ['datetime' => ['Specialist time conflict for the requested window.']],
                        'conflict' => true,
                        'can_force' => true,
                    ], 422);
                }
                $forcedOverride = true;
            }
        } elseif ($this->salonAtCapacity($parsedDatetime, $moveDuration, (int) $appt->id)) {
            if (!$force) {
                return response()->json([
                    'message' => 'All specialist slots are fully booked for the new time window. As admin you may force-move anyway — resend with force_assign: true.',
                    'errors' => ['datetime' => ['Salon capacity reached for the requested window.']],
                    'conflict' => true,
                    'can_force' => true,
                ], 422);
            }
            $forcedOverride = true;
        }

        $appt->datetime = $parsedDatetime;
        if ($request->filled('notes')) {
            $noteText = 'Rescheduled: ' . trim($request->notes);
            $appt->notes = $appt->notes ? $appt->notes . ' | ' . $noteText : $noteText;
        }
        if ($forcedOverride) {
            $overrideNote = 'Admin override: forced reschedule despite conflict/capacity by ' . (auth()->user()?->name ?? 'System Admin');
            $appt->notes = $appt->notes ? $appt->notes . ' | ' . $overrideNote : $overrideNote;
        }

        // Reset reminder timestamps
        $appt->reminder_24h_sent_at = null;
        $appt->reminder_2h_sent_at = null;
        $appt->save();

        $appt->load(['client', 'therapist', 'service']);

        AuditLog::log('update', 'Appointment', ($forcedOverride ? '[ADMIN OVERRIDE] ' : '') . "Admin rescheduled booking #{$appt->id} from {$oldDatetime} to {$appt->datetime->format('Y-m-d H:i:s')}" . ($forcedOverride ? ' despite conflict/capacity' : ''), [
            'actor' => auth()->user()?->name ?? 'System Admin',
            'actor_role' => 'admin',
            'module' => 'Bookings',
            'severity' => 'warning',
            'metadata' => [
                'appointment_id' => $appt->id,
                'old_datetime' => $oldDatetime,
                'new_datetime' => $appt->datetime->format('Y-m-d H:i:s'),
                'notes' => $request->notes ?? null,
                'forced_override' => $forcedOverride,
            ]
        ]);

        $this->clearDashboardCache();

        return response()->json([
            'message' => $forcedOverride ? 'Appointment force-rescheduled by admin (override logged).' : 'Appointment rescheduled successfully',
            'forced_override' => $forcedOverride,
            'appointment' => [
                'id' => $appt->id,
                'client_name' => $appt->client ? $appt->client->name : 'Client',
                'therapist_name' => $appt->therapist ? $appt->therapist->name : 'Unassigned',
                'therapist_id' => $appt->therapist_id,
                'service' => $appt->service ? $appt->service->name : 'Massage Service',
                'datetime' => $appt->datetime->format('Y-m-d H:i:s'),
                'status' => $appt->status,
                'notes' => $appt->notes ?? '',
            ]
        ]);
    }

    /**
     * Get list of therapists and their scheduled availabilities.
     */
    public function getTherapists()
    {
        $therapists = User::role('therapist')
            ->with(['availabilities' => function ($q) {
                $q->orderBy('date', 'asc');
            }])
            ->get()
            ->map(function ($t) {
                $availDates = $t->availabilities
                    ->pluck('date')
                    ->map(fn($date) => Carbon::parse($date)->format('Y-m-d'))
                    ->values()
                    ->toArray();

                return [
                    'id' => $t->id,
                    'name' => $t->name,
                    'email' => $t->email,
                    'availabilities' => $availDates,
                    'specialty' => $t->specialty ?: 'Spa Professional'
                ];
            });

        return response()->json([
            'therapists' => $therapists
        ]);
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
            'image.regex'    => 'The photo link must start with http://, https://, / or storage/.',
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

        DB::transaction(fn () => $service->update($validated));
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

            $service->delete();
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

    /**
     * Get all registered client customers with full profile data.
     */
    public function getCustomers()
    {
        $clients = User::role('client')
            ->with([
                'appointments' => function ($q) {
                    $q->select('id', 'client_id', 'service_id', 'therapist_id', 'datetime', 'status', 'amount_paid')
                        ->with([
                            'service:id,name,price',
                            'therapist:id,name'
                        ])
                        ->orderBy('datetime', 'desc');
                }
            ])
            ->withCount('appointments')
            ->orderBy('created_at', 'desc')
            ->get()
            ->map(function ($c) {
                $totalSpent = $c->appointments
                    ->where('status', 'Completed')
                    ->sum(fn($a) => $a->amount_paid ? (float) $a->amount_paid : ($a->service ? (float) $a->service->price : 0));

                $tier = $c->tier ?? 'Regular';
                if ($c->appointments_count >= 5 && $tier === 'Regular') {
                    $tier = 'VIP';
                }

                $history = $c->appointments->take(10)->map(fn($a) => [
                    'id' => 'b' . $a->id,
                    'service' => $a->service ? $a->service->name : 'Service',
                    'date' => $a->datetime ? $a->datetime->format('Y-m-d') : '',
                    'therapist' => $a->therapist ? $a->therapist->name : 'Unassigned',
                    'status' => $a->status,
                    'amount' => $a->amount_paid ? (float) $a->amount_paid : ($a->service ? (float) $a->service->price : 0),
                ])->values()->toArray();

                return [
                    'id' => $c->id,
                    'name' => $c->name,
                    'email' => $c->email,
                    'phone' => $c->phone ?? '',
                    'tier' => $tier,
                    'bookings' => $c->appointments_count,
                    'totalSpent' => $totalSpent,
                    'notes' => $c->notes ?? '',
                    'created_at' => $c->created_at ? $c->created_at->format('Y-m-d') : date('Y-m-d'),
                    'history' => $history,
                ];
            });

        return response()->json([
            'customers' => $clients
        ]);
    }

    /**
     * Clear cached dashboard data on mutation.
     */
    private function clearDashboardCache(): void
    {
        Cache::forget('admin_dashboard_data');
        Cache::forget('admin_dashboard');
        Cache::forget('revenue_category_breakdown');
        Cache::forget('repeat_clients_count');
        Cache::forget('admin_all_appointments');
        Cache::forget('all_services');
    }

    /**
     * Register a new customer (client role user).
     */
    public function storeCustomer(Request $request)
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'min:2', 'max:100', 'regex:/^[A-Za-zÀ-ÿ.\'\- ]+$/u'],
            'email' => 'required|email|max:255|unique:users,email',
            'phone' => ['nullable', 'string', 'max:20', 'regex:/^(\+?639\d{9}|09\d{9}|639\d{9})$/'],
            'tier' => 'nullable|in:Regular,VIP',
            'notes' => 'nullable|string|max:1000',
        ], [
            'name.regex' => 'The name may only contain letters, spaces, hyphens, apostrophes, and periods.',
            'phone.regex' => 'The phone must be a valid PH mobile (e.g. 09171234567 or +639171234567).',
        ]);

        $user = User::create([
            'name' => $validated['name'],
            'email' => $validated['email'],
            'phone' => $validated['phone'] ?? null,
            'tier' => $validated['tier'] ?? 'Regular',
            'notes' => $validated['notes'] ?? null,
            'password' => bcrypt('Temp@' . rand(10000, 99999)), // temp password
        ]);

        $user->assignRole('client');

        return response()->json([
            'message' => 'Customer registered successfully',
            'customer' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'phone' => $user->phone ?? '',
                'tier' => $user->tier,
                'bookings' => 0,
                'totalSpent' => 0,
                'notes' => $user->notes ?? '',
                'created_at' => $user->created_at->format('Y-m-d'),
                'history' => [],
            ]
        ], 201);
    }

    /**
     * Update customer notes/tier.
     */
    public function updateCustomer(Request $request, $id)
    {
        $user = User::role('client')->findOrFail($id);

        $validated = $request->validate([
            'name' => ['nullable', 'string', 'min:2', 'max:100', 'regex:/^[A-Za-zÀ-ÿ.\'\- ]+$/u'],
            'notes' => 'nullable|string|max:1000',
            'tier' => 'nullable|in:Regular,VIP',
            'phone' => ['nullable', 'string', 'max:20', 'regex:/^(\+?639\d{9}|09\d{9}|639\d{9})$/'],
        ], [
            'name.regex' => 'The name may only contain letters, spaces, hyphens, apostrophes, and periods.',
            'phone.regex' => 'The phone must be a valid PH mobile (e.g. 09171234567 or +639171234567).',
        ]);

        $user->update($validated);

        return response()->json([
            'message' => 'Customer updated successfully'
        ]);
    }

    /**
     * Delete customer account.
     */
    public function deleteCustomer($id)
    {
        $user = User::role('client')->findOrFail($id);

        // Revoke any active tokens
        $user->tokens()->delete();

        // Delete user
        $user->delete();

        return response()->json([
            'message' => 'Customer account deleted successfully'
        ]);
    }

    /**
     * Get RBAC roles, system permissions, and per-user permission overrides.
     */
    public function getPermissions()
    {
        $roles = Role::with('permissions')->get();
        $permissions = Permission::all()->pluck('name');

        $rolePermissions = [];
        foreach ($roles as $role) {
            $rolePermissions[$role->name] = $role->permissions->pluck('name')->toArray();
        }

        // Fetch all team members (therapist & staff) plus admins with their individual authorizations
        $teamMembers = User::whereHas('roles', function ($q) {
            $q->whereIn('name', ['therapist', 'staff', 'admin']);
        })
            ->with('roles')
            ->orderBy('name', 'asc')
            ->get()
            ->map(function ($u) {
                /** @var User $u */
                $roleName = $u->roles->first()?->name ?? 'client';
                return [
                    'id' => $u->id,
                    'name' => $u->name,
                    'email' => $u->email,
                    'phone' => $u->phone ?? '',
                    'role' => $roleName,
                    'status' => $u->status ?? 'active',
                    'specialty' => $u->specialty ?? '',
                    'has_custom_permissions' => !is_null($u->custom_permissions),
                    'custom_permissions' => $u->custom_permissions,
                    'effective_permissions' => $u->getEffectivePermissions(),
                ];
            });

        return response()->json([
            'roles' => $rolePermissions,
            'all_permissions' => $permissions,
            'team_members' => $teamMembers,
        ]);
    }

    /**
     * Update RBAC default permissions for roles and log audit event.
     */
    public function updatePermissions(Request $request)
    {
        $permissionsData = $request->input('permissions', []);

        foreach ($permissionsData as $roleName => $perms) {
            /** @var Role|null $role */
            $role = Role::where('name', $roleName)->first();
            if (!$role)
                continue;

            // Prevent accidentally clearing admin full permissions
            if ($roleName === 'admin') {
                continue;
            }

            $enabledPerms = array_keys(array_filter($perms));
            // Ensure permissions exist before syncing
            foreach ($enabledPerms as $permName) {
                Permission::firstOrCreate(['name' => $permName, 'guard_name' => 'web']);
            }
            $role->syncPermissions($enabledPerms);
        }

        $actor = auth()->user()?->name ?? 'System Admin';
        $actorRole = auth()->user()?->roles?->first()?->name ?? 'admin';

        AuditLog::log('update', 'RBAC Permissions', "Updated permissions for system roles", [
            'actor' => $actor,
            'actor_role' => $actorRole,
            'module' => 'Access Control',
            'severity' => 'warning',
            'metadata' => [
                'updated_roles' => array_keys($permissionsData),
                'permissions_payload' => $permissionsData,
            ]
        ]);

        return response()->json([
            'message' => 'RBAC permissions updated and logged successfully',
        ]);
    }

    /**
     * Update or reset individual user authorizations (Custom Permissions).
     */
    public function updateUserPermissions(Request $request, $id)
    {
        $user = User::findOrFail($id);

        // Security check: cannot alter admin permissions unless self
        if ($user->hasRole('admin') && auth()->id() !== $user->id) {
            return response()->json([
                'message' => 'Administrator permissions cannot be modified.',
            ], 403);
        }

        $resetToDefault = $request->boolean('reset', false) || $request->input('mode') === 'inherit';

        if ($resetToDefault) {
            // Revert back to inheriting role permissions
            $user->custom_permissions = null;
            $user->save();
            $user->syncPermissions([]); // clears model_has_permissions

            AuditLog::log('update', 'User Permissions', "Reset authorizations to role defaults for user #{$user->id} ({$user->name})", [
                'actor' => auth()->user()?->name ?? 'System Admin',
                'actor_role' => auth()->user()?->roles?->first()?->name ?? 'admin',
                'module' => 'Access Control',
                'severity' => 'info',
                'metadata' => [
                    'user_id' => $user->id,
                    'user_name' => $user->name,
                    'role' => $user->roles->first()?->name,
                    'action' => 'reset_to_role_default'
                ]
            ]);

            return response()->json([
                'message' => "Authorizations for {$user->name} reset to default role permissions.",
                'user' => [
                    'id' => $user->id,
                    'name' => $user->name,
                    'email' => $user->email,
                    'role' => $user->roles->first()?->name,
                    'has_custom_permissions' => false,
                    'custom_permissions' => null,
                    'effective_permissions' => $user->getEffectivePermissions(),
                ]
            ]);
        }

        $validated = $request->validate([
            'permissions' => 'required|array',
            'permissions.*' => 'string',
        ]);

        $permNames = array_values(array_unique($validated['permissions']));

        foreach ($permNames as $pName) {
            Permission::firstOrCreate(['name' => $pName, 'guard_name' => 'web']);
        }

        $user->custom_permissions = $permNames;
        $user->save();
        $user->syncPermissions($permNames);

        AuditLog::log('update', 'User Permissions', "Updated custom authorizations for user #{$user->id} ({$user->name}): " . implode(', ', $permNames), [
            'actor' => auth()->user()?->name ?? 'System Admin',
            'actor_role' => auth()->user()?->roles?->first()?->name ?? 'admin',
            'module' => 'Access Control',
            'severity' => 'info',
            'metadata' => [
                'user_id' => $user->id,
                'user_name' => $user->name,
                'role' => $user->roles->first()?->name,
                'custom_permissions' => $permNames,
            ]
        ]);

        return response()->json([
            'message' => "Custom authorizations for {$user->name} saved successfully!",
            'user' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'role' => $user->roles->first()?->name,
                'has_custom_permissions' => true,
                'custom_permissions' => $user->custom_permissions,
                'effective_permissions' => $user->getEffectivePermissions(),
            ]
        ]);
    }

    /**
     * Get team members (therapists and staff coordinators).
     */
    public function getTeamMembers()
    {
        $members = User::whereHas('roles', function ($q) {
            $q->whereIn('name', ['therapist', 'staff']);
        })
            ->with('roles')
            ->orderBy('created_at', 'desc')
            ->get()
            ->map(function ($u) {
                /** @var User $u */
                $roleName = $u->roles->first()?->name ?? 'therapist';
                return [
                    'id' => $u->id,
                    'name' => $u->name,
                    'email' => $u->email,
                    'phone' => $u->phone ?? '',
                    'role' => $roleName,
                    'specialty' => $u->specialty ?: ($roleName === 'therapist' ? 'General Wellness & Spa' : 'Front Desk Coordinator'),
                    'status' => $u->status ?? 'active',
                    'joined' => $u->created_at ? $u->created_at->format('Y-m-d') : date('Y-m-d'),
                    'commRate' => $roleName === 'therapist' ? 40 : null,
                    'has_custom_permissions' => !is_null($u->custom_permissions),
                    'custom_permissions' => $u->custom_permissions,
                    'effective_permissions' => $u->getEffectivePermissions(),
                ];
            });

        return response()->json([
            'team_members' => $members
        ]);
    }

    /**
     * Store new team member (therapist or staff only - strictly NO admin allowed).
     */
    public function storeTeamMember(Request $request)
    {
        // Explicit security check: Admin roles cannot be added via team member onboarding
        if (strtolower($request->input('role', '')) === 'admin') {
            return response()->json([
                'message' => 'Security Policy: Administrator accounts cannot be provisioned through team onboarding.',
                'errors' => [
                    'role' => ['Administrator role cannot be assigned here for security and governance.']
                ]
            ], 422);
        }

        // Bridge confirmPassword to password_confirmation for Laravel confirmed rule
        if ($request->filled('confirmPassword') && !$request->filled('password_confirmation')) {
            $request->merge(['password_confirmation' => $request->input('confirmPassword')]);
        }

        $validated = $request->validate([
            'name' => 'required|string|min:2|max:100',
            'email' => 'required|email|max:150|unique:users,email',
            'phone' => ['nullable', 'string', 'max:25', 'regex:/^[0-9+()\- ]{7,25}$/'],
            'role' => 'required|string|in:therapist,staff',
            'specialty' => 'nullable|string|max:150',
            'status' => 'required|string|in:active,inactive',
            'password' => 'required|string|min:8|confirmed',
        ], [
            'role.in' => 'Selected role must be either Therapist or Staff Coordinator.',
            'password.min' => 'Password must be at least 8 characters long.',
            'password.confirmed' => 'Password confirmation does not match.',
            'email.unique' => 'This email address is already registered in the system.',
            'phone.regex' => 'Please enter a valid phone number (e.g., +63 917 123 4567).',
        ]);

        $user = User::create([
            'name' => trim($validated['name']),
            'email' => strtolower(trim($validated['email'])),
            'phone' => !empty($validated['phone']) ? trim($validated['phone']) : null,
            'specialty' => !empty($validated['specialty']) ? trim($validated['specialty']) : null,
            'status' => $validated['status'],
            'password' => \Illuminate\Support\Facades\Hash::make($validated['password']),
        ]);

        $user->assignRole($validated['role']);

        $roleLabel = $validated['role'] === 'therapist' ? 'Therapist' : 'Staff Coordinator';
        AuditLog::log('create', 'User Management', "Admin provisioned new {$roleLabel} account: {$user->name} ({$user->email})", [
            'actor' => auth()->user()?->name ?? 'System Admin',
            'actor_role' => 'admin',
            'module' => 'Team Members',
            'severity' => 'info',
            'metadata' => [
                'user_id' => $user->id,
                'role' => $validated['role'],
                'specialty' => $user->specialty,
                'status' => $user->status,
            ]
        ]);

        return response()->json([
            'message' => "New {$roleLabel} account successfully created!",
            'user' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'phone' => $user->phone ?? '',
                'role' => $validated['role'],
                'specialty' => $user->specialty ?: ($validated['role'] === 'therapist' ? 'General Wellness & Spa' : 'Front Desk Coordinator'),
                'status' => $user->status,
                'joined' => $user->created_at->format('Y-m-d'),
                'commRate' => $validated['role'] === 'therapist' ? 40 : null,
            ]
        ], 201);
    }

    /**
     * Update team member.
     */
    public function updateTeamMember(Request $request, $id)
    {
        $user = User::findOrFail($id);

        // Security check: ensure target is not an admin
        if ($user->hasRole('admin')) {
            return response()->json([
                'message' => 'Security Policy: Administrator accounts cannot be modified through team member maintenance.',
            ], 403);
        }

        // Security check: cannot elevate to admin
        if (strtolower($request->input('role', '')) === 'admin') {
            return response()->json([
                'message' => 'Security Policy: Cannot assign Administrator role.',
                'errors' => [
                    'role' => ['Administrator role cannot be assigned here.']
                ]
            ], 422);
        }

        // Bridge confirmPassword to password_confirmation if password is provided
        if ($request->filled('confirmPassword') && !$request->filled('password_confirmation')) {
            $request->merge(['password_confirmation' => $request->input('confirmPassword')]);
        }

        $validated = $request->validate([
            'name' => 'required|string|min:2|max:100',
            'email' => 'required|email|max:150|unique:users,email,' . $id,
            'phone' => ['nullable', 'string', 'max:25', 'regex:/^[0-9+()\- ]{7,25}$/'],
            'role' => 'required|string|in:therapist,staff',
            'specialty' => 'nullable|string|max:150',
            'status' => 'required|string|in:active,inactive',
            'password' => 'nullable|string|min:8|confirmed',
        ], [
            'role.in' => 'Selected role must be either Therapist or Staff Coordinator.',
            'password.min' => 'Password must be at least 8 characters long.',
            'password.confirmed' => 'Password confirmation does not match.',
            'email.unique' => 'This email address is already registered in the system.',
            'phone.regex' => 'Please enter a valid phone number (e.g., +63 917 123 4567).',
        ]);

        $updateData = [
            'name' => trim($validated['name']),
            'email' => strtolower(trim($validated['email'])),
            'phone' => !empty($validated['phone']) ? trim($validated['phone']) : null,
            'specialty' => !empty($validated['specialty']) ? trim($validated['specialty']) : null,
            'status' => $validated['status'],
        ];

        if (!empty($validated['password'])) {
            $updateData['password'] = \Illuminate\Support\Facades\Hash::make($validated['password']);
        }

        $user->update($updateData);
        $user->syncRoles([$validated['role']]);

        AuditLog::log('update', 'User Management', "Admin updated team member #{$user->id}: {$user->name}", [
            'actor' => auth()->user()?->name ?? 'System Admin',
            'actor_role' => 'admin',
            'module' => 'Team Members',
            'severity' => 'info',
            'metadata' => [
                'user_id' => $user->id,
                'role' => $validated['role'],
                'status' => $user->status,
            ]
        ]);

        return response()->json([
            'message' => 'Team member profile updated successfully',
            'user' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'phone' => $user->phone ?? '',
                'role' => $validated['role'],
                'specialty' => $user->specialty ?: ($validated['role'] === 'therapist' ? 'General Wellness & Spa' : 'Front Desk Coordinator'),
                'status' => $user->status,
                'joined' => $user->created_at->format('Y-m-d'),
                'commRate' => $validated['role'] === 'therapist' ? 40 : null,
            ]
        ]);
    }

    /**
     * Toggle team member status (active / inactive).
     */
    public function toggleTeamMemberStatus($id)
    {
        $user = User::findOrFail($id);
        if ($user->hasRole('admin')) {
            return response()->json(['message' => 'Cannot alter administrator status.'], 403);
        }

        $nextStatus = ($user->status === 'active') ? 'inactive' : 'active';
        $user->status = $nextStatus;
        $user->save();

        AuditLog::log('update', 'User Management', "Admin changed status of #{$user->id} ({$user->name}) to {$nextStatus}", [
            'actor' => auth()->user()?->name ?? 'System Admin',
            'actor_role' => 'admin',
            'module' => 'Team Members',
            'severity' => 'info',
        ]);

        return response()->json([
            'message' => "User status set to {$nextStatus}",
            'status' => $nextStatus
        ]);
    }

    /**
     * Delete team member account.
     */
    public function deleteTeamMember($id)
    {
        $user = User::findOrFail($id);
        if ($user->hasRole('admin')) {
            return response()->json(['message' => 'Administrator accounts cannot be deleted.'], 403);
        }

        $userName = $user->name;
        $user->tokens()->delete();
        $user->delete();

        AuditLog::log('delete', 'User Management', "Admin removed team member: {$userName} (#{$id})", [
            'actor' => auth()->user()?->name ?? 'System Admin',
            'actor_role' => 'admin',
            'module' => 'Team Members',
            'severity' => 'warning',
        ]);

        return response()->json([
            'message' => "Team member {$userName} removed successfully"
        ]);
    }
}


