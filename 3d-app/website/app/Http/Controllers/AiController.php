<?php

namespace App\Http\Controllers;

use App\Models\Asset;
use App\Services\OpenAiDesigner;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use RuntimeException;

/** AI patterns, Showcase, one-prompt mockups, design edits and image conversion (OpenAI, server-side). */
class AiController extends Controller
{
    public function pattern(Request $request, OpenAiDesigner $designer): JsonResponse
    {
        $data = $request->validate(['motif' => ['required', 'string', 'min:3', 'max:300']]);
        abort_unless(OpenAiDesigner::enabled(), 503, 'AI generation is not configured on this server.');
        set_time_limit(180);
        try {
            return response()->json(['data' => ['patternImage' => $designer->pattern($data['motif'])]]);
        } catch (RuntimeException $e) {
            abort(502, $e->getMessage());
        }
    }

    public function showcase(Request $request, OpenAiDesigner $designer): JsonResponse
    {
        $data = $request->validate([
            'image' => ['required', 'string', 'max:12000000', 'regex:#^data:image/(png|jpeg|webp);base64,#'],
            'scene' => ['required', Rule::in(array_keys(OpenAiDesigner::SCENES))],
            'sport' => ['required', 'string', 'max:40'],
            'garment' => ['required', 'string', 'max:40'],
            'logoText' => ['nullable', 'string', 'max:40'],
            'number' => ['nullable', 'string', 'max:3'],
            'back' => ['sometimes', 'boolean'],
            'name' => ['nullable', 'string', 'max:120'],
        ]);
        abort_unless(OpenAiDesigner::enabled(), 503, 'AI generation is not configured on this server.');
        set_time_limit(240);
        try {
            $jpeg = $designer->showcase($data['image'], $data['scene'], $data);
        } catch (RuntimeException $e) {
            abort(502, $e->getMessage());
        }

        // Keep every showcase in the user's private Assets.
        $path = 'assets/'.$request->user()->id.'/showcase-'.Str::uuid().'.jpg';
        Storage::disk('local')->put($path, $jpeg);
        $asset = $request->user()->assets()->create([
            'name' => mb_substr(($data['name'] ?: 'Kit').' showcase · '.$data['scene'], 0, 120),
            'type' => 'showcase',
            'path' => $path,
            'mime_type' => 'image/jpeg',
            'size' => strlen($jpeg),
        ]);

        return response()->json(['data' => [
            'asset' => $asset,
            'image' => 'data:image/jpeg;base64,'.base64_encode($jpeg),
        ]], 201);
    }

    /** One prompt to a finished HD presentation mockup, saved in Assets. */
    public function mockup(Request $request, OpenAiDesigner $designer): JsonResponse
    {
        $data = $request->validate([
            'prompt' => ['required', 'string', 'min:8', 'max:4000'],
            'sport' => ['required', Rule::in(array_column(config('catalog.sports'), 'id'))],
            'garment' => ['required', Rule::in(array_column(config('catalog.garments'), 'id'))],
            'reference_ids' => ['sometimes', 'array', 'max:4'],
            'reference_ids.*' => ['required', 'integer', 'distinct', Rule::exists('assets', 'id')->where('user_id', $request->user()->id)],
        ]);
        abort_unless(OpenAiDesigner::enabled(), 503, 'AI generation is not configured on this server.');
        // The art direction (up to 90 s) and the HD render (up to 300 s).
        set_time_limit(420);
        $references = $this->references($request, $data['reference_ids'] ?? []);
        $sport = self::sportForAi($data['sport']);
        $garment = collect(config('catalog.garments'))->firstWhere('id', $data['garment'])['name'];
        try {
            $plan = $designer->mockupPlan($data['prompt'], $sport, $garment, $references);
            $jpeg = $designer->renderMockup($plan['prompt'], $references);
        } catch (RuntimeException $e) {
            abort(502, $e->getMessage());
        }

        return response()->json(['data' => [
            ...$this->store($request, $jpeg, 'mockup', 'AI mockup · '.mb_substr($data['prompt'], 0, 80)),
            // What the AI set out to make, said to the client like ChatGPT does.
            'direction' => $plan['direction']['summary'] ?? null,
        ]], 201);
    }

    /**
     * The AI designer's Generate, step 1 (client visual 2026-10-21, images/138.jpg): four design directions for the
     * brief from one planning call, best first. #1 is the PRIMARY; each carries its 3D kit spec for the Studio.
     */
    public function designs(Request $request, OpenAiDesigner $designer): JsonResponse
    {
        $data = $request->validate($this->briefRules($request));
        abort_unless(OpenAiDesigner::enabled(), 503, 'AI generation is not configured on this server.');
        set_time_limit(180);
        [$sport, $garment] = $this->names($data);
        try {
            $directions = $designer->designDirections($data['prompt'], $sport, $garment, $this->references($request, $data['reference_ids'] ?? []));
        } catch (RuntimeException $e) {
            abort(502, $e->getMessage());
        }
        // The designer gets the garment's display name; saved designs need the catalog id.
        $directions = array_map(fn (array $d) => array_replace_recursive($d, ['design' => ['garment' => $data['garment']]]), $directions);

        return response()->json(['data' => ['directions' => $directions, 'summary' => $directions[0]['description'] ?? null, 'planned' => $directions[0]['planned'] ?? false]]);
    }

    /**
     * Step 2, one call per design so each card fills in as it arrives: the direction rendered as the presentation
     * mockup with the client's logos as real image inputs. The PRIMARY (rank 1) and "Make HD" are high quality and
     * kept in Assets; the three options are medium-quality previews.
     */
    public function renderDesign(Request $request, OpenAiDesigner $designer): JsonResponse
    {
        $text = ['nullable', 'string', 'max:1500'];
        $data = $request->validate([
            ...$this->briefRules($request),
            'rank' => ['required', 'integer', 'between:1,4'],
            'quality' => ['nullable', Rule::in(['high', 'medium'])],
            // front: one garment for the option cards; presentation: front and back (the PRIMARY, Make HD).
            'view' => ['nullable', Rule::in(['presentation', 'front'])],
            'name' => ['nullable', 'string', 'max:80'],
            'direction' => ['required', 'array'],
            ...collect(['summary', 'teamName', 'palette', 'theme', 'front', 'back', 'graphics', 'trims', 'presentation', 'body', 'layout'])->mapWithKeys(fn ($k) => ["direction.{$k}" => $text])->all(),
            'direction.ownDesign' => ['sometimes', 'boolean'],
            // The background (client picture 362): part of the generated scene; custom is the client's own picture in Assets.
            'scene' => ['nullable', Rule::in(OpenAiDesigner::SCENES_BG)],
            'scene_id' => ['nullable', 'integer', Rule::exists('assets', 'id')->where('user_id', $request->user()->id)],
            'wide' => ['sometimes', 'boolean'],
        ]);
        abort_unless(OpenAiDesigner::enabled(), 503, 'AI generation is not configured on this server.');
        $quality = $data['quality'] ?? 'medium';
        $scene = $data['scene'] ?? 'auto';
        $sceneImage = $scene === 'custom' && ! empty($data['scene_id']) ? ($this->references($request, [(int) $data['scene_id']])[0] ?? null) : null;
        // All four designs front and back in one tall picture (YOUR DESIGNS, 146.jpg, 2026-10-22); 'front' (one square front
        // view, the old option cards) only when asked.
        $view = $data['view'] ?? 'presentation';
        set_time_limit(330);
        [$sport, $garment] = $this->names($data);
        try {
            $jpeg = $designer->renderDirection($data['prompt'], $sport, $garment, $data['direction'], $this->references($request, $data['reference_ids'] ?? []), $quality, $view, $scene, $sceneImage, (bool) ($data['wide'] ?? false));
        } catch (RuntimeException $e) {
            abort(502, $e->getMessage());
        }
        $name = (($data['name'] ?? null) ?: 'AI design').' · '.mb_substr($data['prompt'], 0, 70);

        return response()->json(['data' => [
            ...($quality === 'high'
                ? $this->store($request, $jpeg, 'mockup', 'AI mockup · '.$name)
                : ['asset' => null, 'image' => 'data:image/jpeg;base64,'.base64_encode($jpeg)]),
            'quality' => $quality,
            'view' => $view,
            'rank' => (int) $data['rank'],
        ]], 201);
    }

    private function briefRules(Request $request): array
    {
        return [
            'prompt' => ['required', 'string', 'min:8', 'max:4000'],
            'sport' => ['required', Rule::in(array_column(config('catalog.sports'), 'id'))],
            'garment' => ['required', Rule::in(array_column(config('catalog.garments'), 'id'))],
            'reference_ids' => ['sometimes', 'array', 'max:4'],
            'reference_ids.*' => ['required', 'integer', 'distinct', Rule::exists('assets', 'id')->where('user_id', $request->user()->id)],
            // (FIXER28 17 Dec, client-1217: the tile chosen with the brief ("Women's fitness top"), so the AI draws that garment.)
            'product' => ['nullable', 'string', 'max:80'],
        ];
    }

    /** @return array{0: string, 1: string} the sport (with its style hint) and the garment, as the AI gets them */
    private function names(array $data): array
    {
        // (FIXER28 17 Dec, client-1217: a chosen tile is named with its own description (and its drawing hint), and the
        // sport without its general style hint, which named other garments: a "Women's fitness top" came back a jersey.)
        $tile = self::tileFor($data['sport'], $data['product'] ?? null, $data['garment']);
        if ($tile) {
            return [collect(config('catalog.sports'))->firstWhere('id', $data['sport'])['name'], self::tileForAi($tile)];
        }

        return [
            self::sportForAi($data['sport']),
            collect(config('catalog.garments'))->firstWhere('id', $data['garment'])['name'],
        ];
    }

    /**
     * The catalogue tile named $product with the garment id $garment: in the sport's own tiles first, then any sport's
     * (a tile chosen under another sport's name). Null when none (a typed garment, or no tile chosen).
     */
    public static function tileFor(string $sport, ?string $product, string $garment): ?array
    {
        $name = mb_strtolower(trim((string) $product));
        if ($name === '') {
            return null;
        }
        $sports = collect(config('catalog.sports'));
        $own = $sports->firstWhere('id', $sport);
        foreach ([[$own], $sports->all()] as $list) {
            foreach ($list as $s) {
                foreach ($s['tiles'] ?? [] as $t) {
                    if (($t['garment'] ?? null) === $garment && mb_strtolower(trim((string) ($t['name'] ?? ''))) === $name) {
                        return $t;
                    }
                }
            }
        }

        return null;
    }

    /** A tile as the AI gets it: "Women's fitness top: Cropped long-sleeve fitness top in stretch fabric (cropped above…)". */
    public static function tileForAi(array $tile): string
    {
        $text = trim((string) $tile['name']);
        $about = rtrim(trim((string) ($tile['description'] ?? '')), '.');
        $hint = trim((string) ($tile['ai'] ?? ''));
        $label = $text.($about !== '' ? ": {$about}" : '').($hint !== '' ? " ({$hint})" : '');
        // (The full kit's pictures stand as worn, top over shorts: its label keeps the word "kit" (OpenAiDesigner::mockupPrompt).)
        return ($tile['garment'] ?? '') === 'fullkit' && ! str_contains(mb_strtolower($label), 'kit') ? "{$label} (full kit)" : $label;
    }

    /**
     * The sport's name for the planning and image prompts, with its catalogue style hint when it has one
     * ("Golf (golf: a premium fitted performance polo, ...)"); sports without a hint read as before.
     */
    public static function sportForAi(string $id): string
    {
        $sport = collect(config('catalog.sports'))->firstWhere('id', $id);
        $hint = trim((string) ($sport['prompt'] ?? ''));

        return $hint === '' ? $sport['name'] : "{$sport['name']} ({$hint})";
    }

    /**
     * "Make it 3D": the mockup redrawn as a flat front and back print sheet,
     * kept in Assets; the Studio's "My design picture" puts it on the 3D kit.
     */
    public function printSheet(Request $request, OpenAiDesigner $designer): JsonResponse
    {
        $data = $request->validate([
            'image' => ['required', 'string', 'max:12000000', 'regex:#^data:image/(png|jpeg|webp);base64,#'],
            'sport' => ['required', Rule::in(array_column(config('catalog.sports'), 'id'))],
            'garment' => ['required', Rule::in(array_column(config('catalog.garments'), 'id'))],
            'reference_ids' => ['sometimes', 'array', 'max:4'],
            'reference_ids.*' => ['required', 'integer', 'distinct', Rule::exists('assets', 'id')->where('user_id', $request->user()->id)],
            'name' => ['nullable', 'string', 'max:80'],
            // The picture shows the front only (an option card made primary): the back is designed to match.
            'front_only' => ['sometimes', 'boolean'],
            // (FIXER28 17 Dec, client-1217: the chosen tile, so the sheet is drawn as that garment.)
            'product' => ['nullable', 'string', 'max:80'],
        ]);
        abort_unless(OpenAiDesigner::enabled(), 503, 'AI generation is not configured on this server.');
        set_time_limit(330);
        $sport = collect(config('catalog.sports'))->firstWhere('id', $data['sport'])['name'];
        $tile = self::tileFor($data['sport'], $data['product'] ?? null, $data['garment']);
        $garment = $tile ? self::tileForAi($tile) : collect(config('catalog.garments'))->firstWhere('id', $data['garment'])['name'];
        try {
            $jpeg = $designer->printSheet($data['image'], $sport, $garment, $this->references($request, $data['reference_ids'] ?? []), (bool) ($data['front_only'] ?? false));
        } catch (RuntimeException $e) {
            abort(502, $e->getMessage());
        }

        return response()->json(['data' => $this->store($request, $jpeg, 'reference', 'Print sheet · '.(($data['name'] ?? null) ?: 'AI design'))], 201);
    }

    /** The user's own saved pictures as data URLs, in the order asked. */
    private function references(Request $request, array $ids): array
    {
        return Asset::whereIn('id', $ids)->where('user_id', $request->user()->id)->get()
            ->sortBy(fn (Asset $a) => array_search($a->id, $ids))
            ->filter(fn (Asset $a) => Storage::disk('local')->exists($a->path))
            ->map(fn (Asset $a) => 'data:'.$a->mime_type.';base64,'.base64_encode(Storage::disk('local')->get($a->path)))
            ->values()->all();
    }

    /** "Ask 3DEEZI to change anything": a plain-language edit of the design. */
    public function edit(Request $request, OpenAiDesigner $designer): JsonResponse
    {
        $data = $request->validate([
            'instruction' => ['required', 'string', 'min:2', 'max:600'],
            'design' => ['required', 'array'],
            'image' => ['sometimes', 'nullable', 'string', 'max:8000000', 'regex:#^data:image/(png|jpeg|webp);base64,#'],
        ]);
        abort_unless(OpenAiDesigner::enabled(), 503, 'AI generation is not configured on this server.');
        set_time_limit(120);
        try {
            return response()->json(['data' => $designer->editDesign($data['design'], $data['instruction'], $data['image'] ?? null)]);
        } catch (RuntimeException $e) {
            abort(502, $e->getMessage());
        }
    }

    /**
     * The image editor's "Describe edits" (AI concepts, mockups, showcases, assets): the picture
     * changed as described, guided by an optional mask, a copy with the client's marks and
     * numbered notes. Answers the new picture; the editor keeps it as a new version.
     */
    public function imageEdit(Request $request, OpenAiDesigner $designer): JsonResponse
    {
        $dataUrl = ['string', 'regex:#^data:image/(png|jpeg|webp);base64,#'];
        $data = $request->validate([
            'image' => ['required', 'max:12000000', ...$dataUrl],
            'mask' => ['nullable', 'string', 'max:6000000', 'regex:#^data:image/png;base64,#'],
            'marked' => ['nullable', 'max:8000000', ...$dataUrl],
            'instruction' => ['required_without:notes', 'nullable', 'string', 'max:1000'],
            'notes' => ['sometimes', 'array', 'max:20'],
            'notes.*.text' => ['required', 'string', 'max:300'],
            'notes.*.x' => ['required', 'numeric', 'between:0,1'],
            'notes.*.y' => ['required', 'numeric', 'between:0,1'],
            'size' => ['nullable', Rule::in(OpenAiDesigner::EDIT_SIZES)],
        ], [
            'instruction.required_without' => 'Describe the change you want, or add a note on the picture.',
            'mask.regex' => 'The mask must be a PNG image.',
        ]);
        // The image model needs readable pictures and a mask the size of the picture.
        $size = fn (?string $url) => $url ? (@getimagesizefromstring((string) base64_decode(substr($url, strpos($url, ',') + 1), true)) ?: null) : null;
        $picture = $size($data['image']);
        if (! $picture) {
            throw ValidationException::withMessages(['image' => 'The picture could not be read. Use a PNG, JPEG or WebP image.']);
        }
        if (filled($data['mask'] ?? null) && array_slice($size($data['mask']) ?: [], 0, 2) !== array_slice($picture, 0, 2)) {
            throw ValidationException::withMessages(['mask' => 'The mask must be the same size as the picture.']);
        }
        abort_unless(OpenAiDesigner::enabled(), 503, 'AI generation is not configured on this server.');
        set_time_limit(330);
        try {
            [$mime, $bytes] = $designer->editImage(
                $data['image'], (string) ($data['instruction'] ?? ''), $data['mask'] ?? null,
                $data['marked'] ?? null, $data['notes'] ?? [], $data['size'] ?? null,
            );
        } catch (RuntimeException $e) {
            abort(502, $e->getMessage());
        }

        return response()->json(['data' => ['image' => 'data:'.$mime.';base64,'.base64_encode($bytes)]]);
    }

    /** Turns an uploaded kit photo or mockup into an editable 3D design. */
    public function convert(Request $request, OpenAiDesigner $designer): JsonResponse
    {
        $data = $request->validate([
            'image' => ['required', 'string', 'max:12000000', 'regex:#^data:image/(png|jpeg|webp);base64,#'],
        ]);
        abort_unless(OpenAiDesigner::enabled(), 503, 'AI generation is not configured on this server.');
        set_time_limit(120);
        try {
            return response()->json(['data' => $designer->convert(
                $data['image'],
                array_column(config('catalog.sports'), 'id'),
                array_column(config('catalog.garments'), 'id'),
            )]);
        } catch (RuntimeException $e) {
            abort(502, $e->getMessage());
        }
    }

    /**
     * Artwork to 3D for headwear and accessories (CP1, client 2026-11-02): a cap (bucket hat, socks, skirt) artwork read
     * for our 3D model: its parts' colours and where its front, back and side logos are, for the page to cut out.
     */
    public function readAccessory(Request $request, OpenAiDesigner $designer): JsonResponse
    {
        $data = $request->validate([
            'image' => ['required', 'string', 'max:12000000', 'regex:#^data:image/(png|jpeg|webp);base64,#'],
            'garment' => ['required', Rule::in(array_keys(OpenAiDesigner::ACCESSORIES))],
        ]);
        abort_unless(OpenAiDesigner::enabled(), 503, 'AI generation is not configured on this server.');
        set_time_limit(90);
        try {
            return response()->json(['data' => $designer->readAccessory($data['image'], $data['garment'])]);
        } catch (RuntimeException $e) {
            abort(502, $e->getMessage());
        }
    }

    /**
     * "Open in 3D Designer" (task 9.116): the AI design picture read for the editable 3D kit: the nearest 3D garment we
     * have (never a refusal), the picture's colours, pattern, team name, back lettering and the club symbol's place.
     */
    public function readDesign(Request $request, OpenAiDesigner $designer): JsonResponse
    {
        $data = $request->validate([
            'image' => ['required', 'string', 'max:12000000', 'regex:#^data:image/(png|jpeg|webp);base64,#'],
            'sport' => ['required', Rule::in(array_column(config('catalog.sports'), 'id'))],
            'garment' => ['required', Rule::in(array_column(config('catalog.garments'), 'id'))],
        ]);
        abort_unless(OpenAiDesigner::enabled(), 503, 'AI generation is not configured on this server.');
        set_time_limit(90);
        $sport = collect(config('catalog.sports'))->firstWhere('id', $data['sport'])['name'];
        try {
            return response()->json(['data' => $designer->readDesign($data['image'], $sport, $data['garment'])]);
        } catch (RuntimeException $e) {
            abort(502, $e->getMessage());
        }
    }

    /** Keeps a generated image in the user's private Assets. */
    private function store(Request $request, string $jpeg, string $type, string $name): array
    {
        $path = 'assets/'.$request->user()->id."/{$type}-".Str::uuid().'.jpg';
        Storage::disk('local')->put($path, $jpeg);
        $asset = $request->user()->assets()->create([
            'name' => mb_substr($name, 0, 120),
            'type' => $type,
            'path' => $path,
            'mime_type' => 'image/jpeg',
            'size' => strlen($jpeg),
        ]);

        return ['asset' => $asset, 'image' => 'data:image/jpeg;base64,'.base64_encode($jpeg)];
    }
}
