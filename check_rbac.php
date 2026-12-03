<?php
$content = file_get_contents('frontend/src/pages/admin/AdminUserMaintenance.jsx');
preg_match_all('/TabRBAC/i', $content, $m);
echo 'TabRBAC occurrences: ' . count($m[0]) . "\n";

// Find lines with TabRBAC
$lines = explode("\n", $content);
foreach ($lines as $i => $line) {
    if (stripos($line, 'TabRBAC') !== false) {
        echo 'Line ' . ($i+1) . ': ' . trim($line) . "\n";
    }
}
