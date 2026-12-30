<?php

namespace App\Http\Controllers;

use App\Models\Preset;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Preset designs (task 9.148). GET /presets: the 3DEEZI presets (everyone). GET /presets/mine: the signed-in
 * customer's own. POST /presets saves the current design as "my preset", or (team: true, admins and 3DEEZI TEAM
 * designers only) as a 3DEEZI preset. PATCH renames, DELETE removes: only the owner (3DEEZI ones: staff).
 * POST /presets/{key}/pictures (staff): a 3DEEZI preset saved by hand, drawn on one 3D model in the staff member's
 * browser (Preset::SAVED; user 30 Dec "Correct model should show in 'All designs'").
 */
class PresetController extends Controller
{
    public function index(): JsonResponse
    {
        if (! Preset::ready() || ! Preset::query()->whereNull('user_id')->exists()) {
            return response()->json(['data' => Preset::fileList()]);
        }

        return response()->json(['data' => Preset::query()->whereNull('user_id')->where('hidden', false)
            ->orderBy('sort')->orderBy('id')->get()->map->present()->values()]);
    }

    /** The 3D models a 3DEEZI preset saved by hand gets a picture on (the browser that draws them asks first). */
    public function models(): JsonResponse
    {
        return response()->json(['data' => array_keys(Preset::pictureModels())]);
    }

    public function mine(Request $request): JsonResponse
    {
        if (! Preset::ready()) {
            return response()->json(['data' => []]);
        }

        return response()->json(['data' => Preset::query()->where('user_id', $request->user()->id)
            ->orderByDesc('id')->get()->map->present()->values()]);
    }

    public function store(Request $request): JsonResponse
    {
        abort_unless(Preset::ready(), 503, 'Presets are being set up. Please try again later.');
        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'description' => ['sometimes', 'nullable', 'string', 'max:300'],
            'design' => ['required', 'array'],
            'thumbnail' => ['sometimes', 'nullable', 'string', 'max:3000000', 'starts_with:data:image/'],
            'team' => ['sometimes', 'boolean'],
            'sport' => ['sometimes', 'nullable', 'string', 'max:40'],
        ]);
        $user = $request->user();
        $team = (bool) ($data['team'] ?? false);
        abort_if($team && ! self::staff($user), 403, 'Only 3DEEZI admins and team designers can save 3DEEZI presets.');
        abort_if(strlen((string) json_encode($data['design'])) > 4000000, 422, 'This design is too large to save as a preset.');
        abort_if(! $team && Preset::query()->where('user_id', $user->id)->count() >= 200, 422, 'You have 200 presets: delete one to save another.');
        $garment = $data['design']['garment'] ?? null;
        $preset = Preset::query()->create([
            'slug' => Preset::newSlug($team),
            'user_id' => $team ? null : $user->id,
            'name' => trim($data['name']),
            'description' => $data['description'] ?? null,
            'sport' => $data['sport'] ?? null,
            'garment' => is_string($garment) ? substr($garment, 0, 40) : null,
            'design' => $data['design'],
            'thumbnail' => $data['thumbnail'] ?? null,
            'sort' => $team ? ((int) Preset::query()->whereNull('user_id')->max('sort')) + 1 : 0,
        ]);

        return response()->json(['data' => $preset->present()], 201);
    }

    public function update(Request $request, Preset $preset): JsonResponse
    {
        $this->owns($request, $preset);
        $data = $request->validate(['name' => ['required', 'string', 'max:120']]);
        $preset->update(['name' => trim($data['name'])]);

        return response()->json(['data' => $preset->present()]);
    }

    public function destroy(Request $request, Preset $preset): JsonResponse
    {
        $this->owns($request, $preset);
        $preset->delete();

        return response()->json(['data' => ['deleted' => true]]);
    }

    /**
     * One picture of a 3DEEZI preset saved by hand on one 3D model. Staff only; the preset must be a 3DEEZI one the 3D view
     * draws (Preset::drawable); the model one of the known ones (its file name comes from that list, never from the
     * request); the picture a small WebP or JPEG that really decodes, kept as a fresh WebP made here. When the folder
     * cannot be written, 503: the cards keep the preset's colours.
     */
    public function picture(Request $request, Preset $preset): JsonResponse
    {
        abort_unless(self::staff($request->user()) && $preset->drawable(), 404);
        $data = $request->validate([
            'model' => ['required', 'string', 'max:80', 'regex:/^[a-z0-9-]+(\.[A-Za-z0-9]+)*$/'],
            'picture' => ['required', 'string', 'max:300000', 'regex:/^data:image\/(webp|jpeg);base64,/'],
        ]);
        $model = Preset::pictureModels()[$data['model']] ?? null;
        abort_if($model === null, 422, 'There is no such 3D model.');
        $bytes = base64_decode(substr($data['picture'], strpos($data['picture'], ',') + 1), true);
        $info = is_string($bytes) && $bytes !== '' ? @getimagesizefromstring($bytes) : false;
        abort_unless(is_array($info) && in_array($info[2], [IMAGETYPE_WEBP, IMAGETYPE_JPEG], true) && $info[0] >= 32 && $info[0] <= 800 && $info[1] >= 32 && $info[1] <= 800, 422, 'This is not a preset picture.');
        abort_unless(function_exists('imagecreatefromstring') && function_exists('imagewebp'), 503, 'Pictures cannot be made on this server.');
        $image = @imagecreatefromstring($bytes);
        abort_unless($image !== false, 422, 'This is not a preset picture.');
        $dir = $preset->pictureDir();
        $kept = false;
        try {
            if ($dir && (is_dir($dir) || @mkdir($dir, 0755, true) || is_dir($dir)) && count(glob($dir.'/*.webp') ?: []) <= 400) {
                $tmp = $dir.'/.'.$model.'.'.bin2hex(random_bytes(4)).'.tmp';
                if (@imagewebp($image, $tmp, 82) && @filesize($tmp) > 0) {
                    $kept = @rename($tmp, $dir.'/'.$model.'.webp');
                }
                if (is_file($tmp)) {
                    @unlink($tmp);
                }
            }
        } finally {
            imagedestroy($image);
        }
        abort_unless($kept, 503, 'The picture could not be kept: the cards show the preset\'s colours.');

        return response()->json(['data' => ['model' => $model, 'pictures' => (object) $preset->pictures()]]);
    }

    private function owns(Request $request, Preset $preset): void
    {
        $user = $request->user();
        abort_unless($preset->user_id === null ? self::staff($user) : $preset->user_id === $user->id, 404);
    }

    public static function staff($user): bool
    {
        return $user && ($user->is_admin || $user->is_designer);
    }
}
