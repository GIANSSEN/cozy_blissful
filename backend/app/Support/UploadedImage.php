<?php

namespace App\Support;

use Illuminate\Support\Facades\Storage;

/**
 * Photos the admin uploads for services and offers live on the "public" disk
 * under services/ or offers/ and are stored on the model as "/storage/<path>".
 */
class UploadedImage
{
    public const FOLDERS = ['services', 'offers'];

    /** Disk path for one of our uploads, or null for an outside link / empty value. */
    public static function diskPath(?string $url): ?string
    {
        if (! $url || ! preg_match('#^/storage/((?:' . implode('|', self::FOLDERS) . ')/[A-Za-z0-9._-]+)$#', $url, $m)) {
            return null;
        }

        return $m[1];
    }

    /** Delete an upload we own once nothing points at it any more. */
    public static function forget(?string $url): void
    {
        $path = self::diskPath($url);
        if ($path && Storage::disk('public')->exists($path)) {
            Storage::disk('public')->delete($path);
        }
    }
}
