<?php

namespace App\Http\Controllers\API;

use App\Http\Controllers\Controller;
use App\Support\UploadedImage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** Admin photo uploads for services and offers. */
class ImageUploadController extends Controller
{
    public function store(Request $request): JsonResponse
    {
        $request->validate([
            'image'  => ['required', 'file', 'image', 'mimes:jpg,jpeg,png,webp', 'max:4096', 'dimensions:min_width=300,min_height=200,max_width=8000,max_height=8000'],
            'folder' => ['required', Rule::in(UploadedImage::FOLDERS)],
        ], [
            'image.required'   => 'Choose a photo to upload.',
            'image.image'      => 'That file is not a photo.',
            'image.mimes'      => 'Use a JPG, PNG or WebP photo.',
            'image.max'        => 'The photo must be 4 MB or smaller.',
            'image.dimensions' => 'The photo must be at least 300 × 200 pixels.',
            'image.uploaded'   => 'The photo could not be uploaded. Use a JPG, PNG or WebP up to 4 MB.',
        ]);

        $path = $request->file('image')->store($request->input('folder'), 'public');
        if (! $path) {
            return response()->json(['message' => 'The photo could not be saved. Please try again.'], 500);
        }

        return response()->json(['url' => '/storage/' . $path], 201);
    }
}
