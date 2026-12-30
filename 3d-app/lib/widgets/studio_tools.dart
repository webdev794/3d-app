import 'dart:convert';
import 'dart:ui' as ui;

import 'package:file_selector/file_selector.dart';
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:flutter/services.dart';

import '../app_controller.dart';
import '../design_document.dart';
import '../own_patterns.dart';
import '../garment_style.dart' show viewerGarmentOf;
import '../gradient_presets.dart';
import '../model_flags.dart';
import '../project_sync.dart';
import 'flow_ui.dart';
import 'showroom.dart' show ColorWheel;
import 'ui.dart';

/// The Waterproof Jacket's Zips row: its secondary colour itself, not an
/// area colour of its own (design_document.dart trackRowIsSecondary).
bool _secondaryRow(AppController c, String key) =>
    isTrack(c.garment) && trackRowIsSecondary(key, c.zoneColors);

// (RUGBYV 2026-11-20: a track jacket on its 3D model has its stand-up collar only: the Style panel offers no hood.)
bool _trackModelOn(Map<String, String> z) => [
  'tjModel',
  'tsJacket',
  'windbreakerJacket',
  'pufferVest',
  'womenWindbreaker',
].any((f) => RegExp(r'^#[0-9a-fA-F]{6}$').hasMatch(z[f] ?? ''));

/// "1 panel", "6 panels": a print layout's panels on the kit.
String _panels(int n) => '$n panel${n == 1 ? '' : 's'}';

/// Patterns › the garment's areas (area key, label), as the website's Studio
/// (patternAreas): only the areas the 3D viewer paints on that garment
/// (viewer zones.js). Shorts have no shoulders or sleeves, and a singlet no
/// sleeves (its outline ends at x 0.254, the sleeve area starts at 0.27: a
/// pattern there painted nothing); the full kit's jersey has both.
/// The Patterns areas the 3D kit can show (the viewer's designApplied `areas`,
/// PATTERNDND): on a model split into pieces only the areas with a matching
/// part; null shows them all.
List<String>? viewerPieceAreas;

List<(String, String)> patternAreas(String garment, {String? trackStyle}) {
  final all = _patternAreas(garment, trackStyle: trackStyle);
  final shown = viewerPieceAreas;
  return shown == null
      ? all
      : [
          for (final a in all)
            if (shown.contains(a.$1)) a,
        ];
}

List<(String, String)> _patternAreas(String garment, {String? trackStyle}) {
  // The socks, the cap and the bucket hat: the viewer paints a pattern on the
  // whole garment only (zones.js: one area).
  if (garment == 'Socks' ||
      garment == 'Cap' ||
      garment == '5 panel cap' ||
      garment == 'Beanie' ||
      garment == 'Bucket hat') {
    return const [('body', 'Body')];
  }
  final shorts = garment == 'Shorts', skirt = garment == 'Skirt';
  return [
    ('body', shorts || skirt ? 'Body' : garmentZones['body']!),
    if (!shorts && !skirt) ('yoke', garmentZones['yoke']!),
    if (!shorts && !skirt && garment != 'Singlet' && garment != 'Netball dress')
      ('sleeves', garmentZones['sleeves']!),
    ('sides', garmentZones['sides']!),
    ('hem', shorts ? 'Leg hems' : garmentZones['hem']!),
    if (garment == 'Polo with pocket') ('pocket', garmentZones['pocket']!),
    // A hoodie's pocket is its kangaroo pocket.
    if (isHoodie(garment)) ...[('pocket', 'Kangaroo pocket'), ('hood', 'Hood')],
    // The track jacket's stand-up collar, or its hood.
    if (isTrack(garment)) ('hood', trackStyle == 'hood' ? 'Hood' : 'Collar'),
  ];
}

/// Tools edit the same document as the web studio and the live 2D board.
class StudioArtworkTool extends StatefulWidget {
  const StudioArtworkTool(this.c, {super.key});
  final AppController c;

  @override
  State<StudioArtworkTool> createState() => _StudioArtworkToolState();
}

class _StudioArtworkToolState extends State<StudioArtworkTool> {
  final _text = TextEditingController();
  bool _processing = false;
  AppController get c => widget.c;

  /// A factory print layout, or a design picture ([picture]: the finished
  /// design's front and back drawn flat): kept with the saved assets, checked
  /// in the 3D view (this sheet closes for it), then put on the kit.
  Future<void> _uploadLayout({bool picture = false}) async {
    if (!c.signedIn) {
      showToast(
        context,
        picture
            ? 'Sign in to use your design picture: it is kept with your saved assets.'
            : 'Sign in to use print layouts: the file is kept with your saved assets.',
      );
      c.go(AppScreen.auth);
      return;
    }
    final file = await openFile(
      acceptedTypeGroups: [
        XTypeGroup(
          label: picture ? 'Design pictures' : 'Print layouts',
          extensions: ['pdf', 'svg', 'png', 'jpg', 'jpeg', if (picture) 'webp'],
          mimeTypes: [
            'application/pdf',
            'image/svg+xml',
            'image/png',
            'image/jpeg',
            if (picture) 'image/webp',
          ],
          uniformTypeIdentifiers: const [
            'com.adobe.pdf',
            'public.svg-image',
            'public.png',
            'public.jpeg',
          ],
        ),
      ],
    );
    if (file == null || !mounted) return;
    await _putOn(file.name, () => file.readAsBytes(), picture: picture);
  }

  /// Puts a design picture or print layout on, from an upload or from a file
  /// the account keeps ([kept], its asset id: not stored again).
  Future<void> _putOn(
    String name,
    Future<Uint8List> Function() read, {
    required bool picture,
    int? kept,
  }) async {
    final messenger = ScaffoldMessenger.of(context);
    void say(String text) {
      messenger.hideCurrentSnackBar();
      messenger.showSnackBar(
        SnackBar(
          content: Text(text),
          behavior: SnackBarBehavior.floating,
          backgroundColor: Palette.surface2,
          showCloseIcon: true,
          duration: const Duration(seconds: 4),
        ),
      );
    }

    if (ModalRoute.of(context) is PopupRoute) Navigator.of(context).pop();
    say('Reading ${cleanFileName(name)}…');
    try {
      final bytes = await read();
      final message = picture
          ? await c.importDesignPicture(name, bytes, kept: kept)
          : await c.importPrintLayout(name, bytes, kept: kept);
      if (message != null) say(message);
    } on Object catch (error) {
      say('$error');
    }
  }

  /// Choose from my assets (user 9 Dec): the account's kept files a design
  /// picture or a print layout can be made from, newest first; the chosen
  /// one goes on exactly like an upload.
  Future<void> _chooseKept({bool picture = false}) async {
    if (!c.signedIn) {
      showToast(context, 'Sign in to choose from your saved assets.');
      c.go(AppScreen.auth);
      return;
    }
    const endings = {
      'application/pdf': '.pdf',
      'image/svg+xml': '.svg',
      'image/png': '.png',
      'image/jpeg': '.jpg',
      'image/webp': '.webp',
    };
    final kinds = picture
        ? const {'layout', 'design', 'artwork', 'reference'}
        : const {'layout', 'design'};
    List<Map<String, dynamic>> list;
    try {
      list = [
        for (final a in await c.api.assets())
          if (kinds.contains(a['type']) &&
              endings[a['mime_type']] != null &&
              (picture || a['mime_type'] != 'image/webp'))
            a,
      ];
    } on Object catch (error) {
      if (mounted) showToast(context, '$error');
      return;
    }
    if (!mounted) return;
    final chosen = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      backgroundColor: Palette.surface,
      builder: (sheet) => SafeArea(
        child: ConstrainedBox(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.sizeOf(sheet).height * 0.6,
          ),
          child: ListView(
            shrinkWrap: true,
            padding: const EdgeInsets.symmetric(vertical: 12),
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                child: Text(
                  picture
                      ? 'Choose your design picture'
                      : 'Choose your print layout',
                  style: const TextStyle(fontWeight: FontWeight.w800),
                ),
              ),
              if (list.isEmpty)
                const Padding(
                  padding: EdgeInsets.all(16),
                  child: Text(
                    'No saved files of this kind yet. Upload one: it is kept '
                    'in Assets for next time.',
                    style: TextStyle(color: Palette.muted),
                  ),
                ),
              for (final a in list)
                ListTile(
                  leading: const Icon(Icons.description_outlined),
                  title: Text(
                    cleanFileName('${a['name']}'),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                  onTap: () => Navigator.of(sheet).pop(a),
                ),
            ],
          ),
        ),
      ),
    );
    if (chosen == null || !mounted) return;
    final id = chosen['id'] as int;
    final ending = endings[chosen['mime_type']]!;
    var name = cleanFileName('${chosen['name']}');
    final lower = name.toLowerCase();
    if (!lower.endsWith(ending) &&
        !(ending == '.jpg' && lower.endsWith('.jpeg'))) {
      name += ending;
    }
    await _putOn(
      name,
      () async {
        final url = await c.api.assetDataUrl(id);
        return base64Decode(url.substring(url.indexOf(',') + 1));
      },
      picture: picture,
      kept: id,
    );
  }

  void _add(Map<String, dynamic> layer) {
    if (c.layers.length >= 40) {
      showToast(context, 'A design supports up to 40 artwork layers.');
      return;
    }
    c.addLayer(layer);
  }

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _upload() async {
    final image = await pickPhoto(context);
    if (!mounted || image == null) return;
    final src = ProjectSync.dataUrl(image);
    if (src == null) {
      showToast(context, 'Choose a PNG, JPEG or WebP image.');
      return;
    }
    if (src.length > 4000000) {
      showToast(context, 'Choose a smaller image (under 3 MB) for artwork.');
      return;
    }
    c.artwork.add(image);
    _add({'type': 'image', 'name': 'Artwork', 'src': src});
  }

  Future<void> _process({bool removeBg = false, String? tint}) async {
    final layer = c.selectedLayer;
    final process = c.processArtwork;
    if (layer == null || layer['src'] is! String || process == null) return;
    setState(() => _processing = true);
    try {
      final src = await process(
        layer['src'] as String,
        removeBg: removeBg,
        tint: tint,
      );
      if (!mounted) return;
      if (c.layers.any((item) => item['id'] == layer['id'])) {
        c.changeLayer(layer['id'] as String, {'src': src});
      }
    } on Object catch (error) {
      if (mounted) showToast(context, '$error');
    } finally {
      if (mounted) setState(() => _processing = false);
    }
  }

  void _change(Map<String, dynamic> patch) {
    final id = c.selectedLayerId;
    if (id != null) c.changeLayer(id, patch);
  }

  Widget _slider(
    String label,
    String field,
    double min,
    double max,
    double fallback,
  ) {
    final value = (c.selectedLayer?[field] as num?)?.toDouble() ?? fallback;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          '$label: ${value.toStringAsFixed(field == 'rot' ? 0 : 2)}',
          style: const TextStyle(color: Palette.muted, fontSize: 12),
        ),
        Slider(
          key: ValueKey('layer-$field'),
          min: min,
          max: max,
          value: value.clamp(min, max),
          onChangeStart: (_) => c.edit(() {}),
          onChanged: (next) {
            final id = c.selectedLayerId;
            if (id != null) c.changeLayer(id, {field: next}, record: false);
          },
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final layer = c.selectedLayer;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const ScreenTitle('ARTWORK & LAYERS', size: 20, align: TextAlign.left),
        const SizedBox(height: 8),
        const Text(
          'Add artwork here, then use the artboard to drag, resize and rotate it.',
          style: TextStyle(color: Palette.muted, fontSize: 12),
        ),
        const SizedBox(height: 12),
        SecondaryButton(
          label: 'UPLOAD IMAGE / LOGO',
          icon: Icons.upload,
          onPressed: _processing ? null : _upload,
        ),
        const SectionLabel('My design picture'),
        const Text(
          'A finished picture of your design: the front and back of the '
          'garment drawn flat, side by side. It goes onto the 3D kit exactly '
          'as drawn: the whole pattern, your logos in their places. '
          'Singlets, jerseys, training tees and polos.',
          style: TextStyle(color: Palette.muted, fontSize: 12),
        ),
        const SizedBox(height: 8),
        if (c.layout case final layout? when layout['kind'] == 'drawing') ...[
          Row(
            children: [
              const Icon(Icons.check_circle, size: 16, color: Palette.cyan),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  '${layout['name']} · on the 3D kit as drawn',
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 12.5),
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          SecondaryButton(
            label: 'REMOVE DESIGN PICTURE',
            icon: Icons.layers_clear_outlined,
            onPressed: () {
              c.edit(() => c.layout = null);
              showToast(
                context,
                'Design picture removed: back to your designed kit. Put my '
                'design picture back (here) or Undo returns it.',
              );
            },
          ),
        ] else ...[
          if (c.shelvedLayouts['drawing'] case final back?) ...[
            SecondaryButton(
              label: 'PUT MY DESIGN PICTURE BACK',
              icon: Icons.undo,
              onPressed: () {
                c.putLayoutBack('drawing');
                showToast(
                  context,
                  '${back.layout['name']} is back on the 3D kit as drawn.',
                );
              },
            ),
            const SizedBox(height: 6),
          ],
          SecondaryButton(
            label: 'UPLOAD MY DESIGN PICTURE',
            icon: Icons.add_photo_alternate_outlined,
            onPressed: c.checkLayout == null
                ? null
                : () => _uploadLayout(picture: true),
          ),
          const SizedBox(height: 6),
          SecondaryButton(
            label: 'CHOOSE FROM MY ASSETS',
            icon: Icons.folder_open_outlined,
            onPressed: c.checkLayout == null
                ? null
                : () => _chooseKept(picture: true),
          ),
        ],
        const SectionLabel('Factory print layout'),
        const Text(
          'The finished print file from the factory (PDF, SVG or PNG with the '
          'cut panels laid flat and named FRONT BODY, LEFT SLEEVE …): each '
          'panel goes onto the 3D kit, the same way every time.',
          style: TextStyle(color: Palette.muted, fontSize: 12),
        ),
        const SizedBox(height: 8),
        if (c.layout case final layout? when layout['kind'] != 'drawing') ...[
          Row(
            children: [
              const Icon(Icons.check_circle, size: 16, color: Palette.cyan),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  '${layout['name']} · '
                  '${_panels((layout['roles'] as List).where((role) => role != 'none').length)}'
                  ' on the kit',
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 12.5),
                ),
              ),
            ],
          ),
          CheckboxListTile(
            contentPadding: EdgeInsets.zero,
            dense: true,
            controlAffinity: ListTileControlAffinity.leading,
            value: layout['joinLines'] != false,
            onChanged: (on) =>
                c.edit(() => c.layout = {...layout, 'joinLines': on ?? true}),
            title: const Text(
              'Join the sleeve bands to the sleeves (no white line between them)',
              style: TextStyle(fontSize: 12.5),
            ),
          ),
          const SizedBox(height: 4),
          SecondaryButton(
            label: 'REMOVE PRINT LAYOUT',
            icon: Icons.layers_clear_outlined,
            onPressed: () {
              c.edit(() => c.layout = null);
              showToast(
                context,
                'Print layout removed: back to your designed kit. Put the '
                'print layout back (here) or Undo returns it.',
              );
            },
          ),
        ] else ...[
          if (c.shelvedLayouts['print'] case final back?) ...[
            SecondaryButton(
              label: 'PUT THE PRINT LAYOUT BACK',
              icon: Icons.undo,
              onPressed: () {
                c.putLayoutBack('print');
                showToast(
                  context,
                  '${back.layout['name']} is back on the 3D kit.',
                );
              },
            ),
            const SizedBox(height: 6),
          ],
          SecondaryButton(
            label: 'UPLOAD PRINT LAYOUT',
            icon: Icons.upload_file,
            onPressed: c.checkLayout == null ? null : _uploadLayout,
          ),
          const SizedBox(height: 6),
          SecondaryButton(
            label: 'CHOOSE FROM MY ASSETS',
            icon: Icons.folder_open_outlined,
            onPressed: c.checkLayout == null ? null : _chooseKept,
          ),
        ],
        const SizedBox(height: 10),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _text,
                maxLength: 120,
                decoration: const InputDecoration(
                  labelText: 'Artwork text',
                  counterText: '',
                ),
              ),
            ),
            IconButton(
              tooltip: 'Add text layer',
              icon: const Icon(Icons.add),
              onPressed: () {
                if (_text.text.trim().isEmpty) return;
                _add({
                  'type': 'text',
                  'text': _text.text.trim(),
                  'size': 0.06,
                  'color': ProjectSync.hex(c.accentColor),
                });
                _text.clear();
              },
            ),
          ],
        ),
        const SectionLabel('Add a shape'),
        Wrap(
          spacing: 8,
          children: [
            for (final shape in ['rectangle', 'ellipse', 'triangle'])
              ActionChipPill(
                shape,
                onTap: () => _add({
                  'type': 'shape',
                  'shape': shape,
                  'h': 0.12,
                  'color': ProjectSync.hex(c.accentColor),
                }),
              ),
          ],
        ),
        const SectionLabel('Layers'),
        if (c.layers.isEmpty)
          const Text(
            'No artwork layers yet.',
            style: TextStyle(color: Palette.muted),
          ),
        for (final item in c.layers.reversed)
          ListTile(
            contentPadding: EdgeInsets.zero,
            selected: item['id'] == c.selectedLayerId,
            selectedColor: Palette.cyan,
            leading: Icon(switch (item['type']) {
              'text' => Icons.text_fields,
              'shape' => Icons.category_outlined,
              _ => Icons.image_outlined,
            }),
            title: Text(
              '${item['text'] ?? item['name'] ?? item['shape'] ?? 'Image'}',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
            subtitle: Text('${item['part']} / ${item['side']}'),
            onTap: () => c.selectLayer(item['id'] as String),
            trailing: IconButton(
              tooltip: 'Delete layer',
              onPressed: () => c.removeLayer(item['id'] as String),
              icon: const Icon(Icons.delete_outline),
            ),
          ),
        if (layer != null) ...[
          const SectionLabel('Selected artwork'),
          // Made in the Artboard: open the same design, change it and send it
          // again to update this artwork in place.
          if (layer['artboard'] case final num doc) ...[
            SecondaryButton(
              label: 'EDIT IN ARTBOARD',
              icon: Icons.draw_outlined,
              onPressed: () {
                if (ModalRoute.of(context) is PopupRoute) {
                  Navigator.of(context).pop();
                }
                c.editInArtboard(doc.toInt());
              },
            ),
            const SizedBox(height: 8),
          ],
          Wrap(
            spacing: 8,
            runSpacing: 4,
            children: [
              for (final side in ['front', 'back'])
                ActionChipPill(
                  side,
                  selected: layer['side'] == side,
                  onTap: () => _change({'side': side}),
                ),
              if (c.garment == 'Full Kit')
                for (final part in ['top', 'shorts'])
                  ActionChipPill(
                    part,
                    selected: layer['part'] == part,
                    onTap: () => _change({
                      'part': part,
                      'y': part == 'shorts' ? 0.23 : 0.43,
                    }),
                  ),
              ActionChipPill(
                'Duplicate',
                onTap: () {
                  final copy = {...layer}..remove('id');
                  copy['x'] = ((copy['x'] as num?) ?? 0) + 0.03;
                  _add(copy);
                },
              ),
              ActionChipPill(
                'Bring forward',
                onTap: () => c.edit(() {
                  c.layers = [
                    ...c.layers.where((item) => item['id'] != layer['id']),
                    layer,
                  ];
                }),
              ),
            ],
          ),
          if (layer['type'] == 'text')
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 10),
              child: TextFormField(
                key: ValueKey(layer['id']),
                initialValue: layer['text'] as String? ?? '',
                maxLength: 120,
                decoration: const InputDecoration(labelText: 'Edit text'),
                onChanged: (value) => _change({'text': value}),
              ),
            ),
          _slider('Horizontal position', 'x', -0.38, 0.38, 0),
          _slider('Height from hem', 'y', 0, 0.8, 0.43),
          if (layer['type'] == 'text')
            _slider('Text size', 'size', 0.015, 0.25, 0.06)
          else
            _slider('Width', 'w', 0.025, 0.6, 0.16),
          if (layer['type'] == 'shape')
            _slider('Height', 'h', 0.025, 0.6, 0.12),
          _slider('Rotation', 'rot', -180, 180, 0),
          _slider('Opacity', 'opacity', 0.1, 1, 1),
          if (layer['type'] == 'image') ...[
            const Text(
              'Background removal clears a connected, plain background. Complex photos may need a prepared transparent PNG.',
              style: TextStyle(color: Palette.muted, fontSize: 11),
            ),
            const SizedBox(height: 8),
            SecondaryButton(
              label: _processing ? 'PROCESSING...' : 'REMOVE BACKGROUND',
              icon: Icons.auto_fix_high,
              onPressed: _processing || c.processArtwork == null
                  ? null
                  : () => _process(removeBg: true),
            ),
            const SectionLabel('Tint artwork'),
          ] else
            const SectionLabel('Artwork colour'),
          Wrap(
            spacing: 8,
            children: [
              for (final color in [
                Colors.white,
                Colors.black,
                c.mainColor,
                c.secondaryColor,
                c.accentColor,
              ])
                IconButton(
                  tooltip: 'Use ${ProjectSync.hex(color)}',
                  icon: Icon(Icons.circle, color: color),
                  onPressed: _processing
                      ? null
                      : () => layer['type'] == 'image'
                            ? _process(tint: ProjectSync.hex(color))
                            : _change({'color': ProjectSync.hex(color)}),
                ),
            ],
          ),
        ],
      ],
    );
  }
}

/// GRADIENT FILL in the Colours tool: CHOOSE GRADIENT opens the presets sheet; From, To and Angle edit the selected
/// colour zone's gradient (the stops between From and To are kept), and it can be turned off (solid colour).
class StudioGradientTool extends StatefulWidget {
  const StudioGradientTool(this.c, {super.key, this.slot = 0});
  final AppController c;

  /// The selected colour zone: 0 Primary, 1 Secondary, 2 Accent (solid only).
  final int slot;

  @override
  State<StudioGradientTool> createState() => _StudioGradientToolState();
}

class _StudioGradientToolState extends State<StudioGradientTool> {
  bool _dragging = false;
  AppController get c => widget.c;

  void _live(Map<String, dynamic> g) {
    if (_dragging) {
      c.update(() => setZoneGradient(c, widget.slot, g));
    } else {
      _dragging = true;
      c.edit(() => setZoneGradient(c, widget.slot, g));
    }
  }

  @override
  Widget build(BuildContext context) {
    final slot = widget.slot;
    final g = zoneGradient(c, slot);
    final stops = g == null ? const <GradientStop>[] : gradientStops(g);
    final angle = ((g?['angle'] as num?) ?? 0).toDouble();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const SectionLabel('Gradient fill'),
        if (slot == 2)
          const Text(
            'Names, numbers and the wordmark stay a solid colour. Choose Primary or Secondary for a gradient fill.',
            style: TextStyle(color: Palette.muted, fontSize: 11),
          )
        else ...[
          SizedBox(
            width: double.infinity,
            child: OutlinedButton(
              key: const ValueKey('choose-gradient'),
              style: OutlinedButton.styleFrom(
                foregroundColor: Palette.text,
                side: const BorderSide(color: Palette.cyan, width: 1.5),
                backgroundColor: Palette.cyan.withValues(alpha: .06),
                padding: const EdgeInsets.symmetric(vertical: 13),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(10),
                ),
              ),
              onPressed: () => showGradientPresets(context, c, slot),
              child: const Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Text(
                    'CHOOSE GRADIENT',
                    style: TextStyle(
                      fontWeight: FontWeight.w800,
                      letterSpacing: 1.4,
                      fontSize: 12,
                    ),
                  ),
                  Icon(Icons.chevron_right, size: 18),
                ],
              ),
            ),
          ),
          const SizedBox(height: 10),
          if (g == null || stops.isEmpty)
            const Text(
              'Solid colour. Choose a gradient to blend colours across this zone.',
              style: TextStyle(color: Palette.muted, fontSize: 11),
            )
          else ...[
            Row(
              children: [
                for (final (i, label) in const [(0, 'From'), (1, 'To')]) ...[
                  if (i == 1) const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          label,
                          style: const TextStyle(
                            color: Palette.muted,
                            fontSize: 11,
                          ),
                        ),
                        const SizedBox(height: 6),
                        GestureDetector(
                          key: ValueKey('gradient-$label'),
                          onTap: () => showGradientPresets(
                            context,
                            c,
                            slot,
                            editStop: i == 0 ? 0 : stops.length - 1,
                          ),
                          child: Container(
                            height: 40,
                            decoration: BoxDecoration(
                              color: (i == 0 ? stops.first : stops.last).color,
                              borderRadius: BorderRadius.circular(7),
                              border: Border.all(color: Palette.border),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ],
            ),
            if (stops.length > 2) ...[
              const SizedBox(height: 8),
              Container(
                height: 20,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  gradient: flutterGradient(stops),
                  borderRadius: BorderRadius.circular(6),
                  border: Border.all(color: Palette.border),
                ),
                child: Text(
                  '${stops.length} COLOURS',
                  style: const TextStyle(
                    fontSize: 9,
                    fontWeight: FontWeight.w700,
                    letterSpacing: 1.4,
                    color: Colors.white,
                  ),
                ),
              ),
            ],
            const SizedBox(height: 8),
            Text(
              'Angle · ${angle.round()}°',
              style: const TextStyle(color: Palette.muted, fontSize: 11),
            ),
            Slider(
              key: const ValueKey('gradient-angle'),
              value: angle.clamp(0, 360).toDouble(),
              max: 360,
              divisions: 72,
              activeColor: Palette.cyan,
              onChanged: (v) => _live({...g, 'angle': v.round()}),
              onChangeEnd: (_) => _dragging = false,
            ),
            TextButton.icon(
              key: const ValueKey('gradient-off'),
              onPressed: () => c.edit(() => setZoneGradient(c, slot, null)),
              icon: const Icon(Icons.close, size: 15),
              label: const Text(
                'Turn gradient off · solid colour',
                style: TextStyle(fontSize: 12),
              ),
              style: TextButton.styleFrom(foregroundColor: Palette.muted),
            ),
          ],
        ],
      ],
    );
  }
}

/// GRADIENT PRESETS as a compact bottom sheet: the presets, then CREATE CUSTOM GRADIENT (stops, colour wheel and
/// hex). Every choice is one undo step and shows on the 3D kit at once; closing (X, a tap outside, Back) keeps it.
Future<void> showGradientPresets(
  BuildContext context,
  AppController c,
  int slot, {
  int? editStop,
}) => showModalBottomSheet<void>(
  context: context,
  isScrollControlled: true,
  backgroundColor: Colors.transparent,
  barrierColor: Colors.black26,
  constraints: BoxConstraints(
    maxHeight: MediaQuery.sizeOf(context).height * .62,
    maxWidth: 560,
  ),
  builder: (_) => GradientPresetsSheet(c: c, slot: slot, editStop: editStop),
);

class GradientPresetsSheet extends StatefulWidget {
  const GradientPresetsSheet({
    super.key,
    required this.c,
    required this.slot,
    this.editStop,
  });
  final AppController c;
  final int slot;
  final int? editStop;
  @override
  State<GradientPresetsSheet> createState() => _GradientPresetsSheetState();
}

class _GradientPresetsSheetState extends State<GradientPresetsSheet> {
  late bool _custom = widget.editStop != null;
  late int _stop = widget.editStop ?? 0;
  bool _dragging = false;
  AppController get c => widget.c;

  Map<String, dynamic>? get _g => zoneGradient(c, widget.slot);
  num get _angle => (_g?['angle'] as num?) ?? 0;

  void _apply(Map<String, dynamic>? g) =>
      c.edit(() => setZoneGradient(c, widget.slot, g));
  void _live(Map<String, dynamic> g) {
    if (_dragging) {
      c.update(() => setZoneGradient(c, widget.slot, g));
    } else {
      _dragging = true;
      _apply(g);
    }
  }

  void _startCustom() {
    setState(() {
      _custom = true;
      _stop = 0;
    });
    if (_g == null) {
      final base = widget.slot == 0 ? c.mainColor : c.secondaryColor;
      final other = widget.slot == 0 ? c.secondaryColor : c.mainColor;
      _apply(
        makeGradient([
          GradientStop(ProjectSync.hex(base), 0),
          GradientStop(ProjectSync.hex(other), 1),
        ], 0),
      );
    }
  }

  void _addStop(List<GradientStop> stops) {
    if (stops.length >= 6) return;
    var at = 0;
    for (var i = 1; i < stops.length; i++) {
      if (stops[i].at - stops[i - 1].at > stops[at + 1].at - stops[at].at)
        at = i - 1;
    }
    final mixed = Color.lerp(stops[at].color, stops[at + 1].color, .5)!;
    final next = [...stops]
      ..insert(
        at + 1,
        GradientStop(
          ProjectSync.hex(mixed),
          (stops[at].at + stops[at + 1].at) / 2,
        ),
      );
    _apply(makeGradient(next, _angle));
    setState(() => _stop = at + 1);
  }

  void _removeStop(List<GradientStop> stops, int i) {
    if (stops.length <= 2) return;
    _apply(makeGradient([...stops]..removeAt(i), _angle));
    setState(() => _stop = (i - 1).clamp(0, stops.length - 2));
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: c,
    builder: (context, _) {
      final g = _g;
      final stops = g == null ? const <GradientStop>[] : gradientStops(g);
      final stop = stops.isEmpty ? 0 : _stop.clamp(0, stops.length - 1);
      final zone = const ['PRIMARY', 'SECONDARY', 'ACCENT'][widget.slot];
      return Container(
        decoration: BoxDecoration(
          gradient: const LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [Color(0xf70a1824), Color(0xfa050e18)],
          ),
          borderRadius: const BorderRadius.vertical(top: Radius.circular(18)),
          border: Border.all(
            color: Palette.cyan.withValues(alpha: .45),
            width: 1.2,
          ),
          boxShadow: [
            BoxShadow(
              color: Palette.cyan.withValues(alpha: .16),
              blurRadius: 20,
            ),
          ],
        ),
        child: SafeArea(
          top: false,
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Center(
                  child: Container(
                    width: 42,
                    height: 4,
                    margin: const EdgeInsets.only(bottom: 8),
                    decoration: BoxDecoration(
                      color: const Color(0xff3b5a69),
                      borderRadius: BorderRadius.circular(2),
                    ),
                  ),
                ),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text(
                            'GRADIENT PRESETS',
                            style: TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 1.8,
                              fontSize: 14,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Apply to selected colour zone · $zone',
                            style: const TextStyle(
                              color: Palette.muted,
                              fontSize: 11.5,
                            ),
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      key: const ValueKey('gradient-close'),
                      tooltip: 'Close',
                      onPressed: () => Navigator.of(context).pop(),
                      icon: const Icon(
                        Icons.close,
                        color: Palette.text,
                        size: 20,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                GridView.count(
                  crossAxisCount: 4,
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  mainAxisSpacing: 8,
                  crossAxisSpacing: 8,
                  childAspectRatio: 1.25,
                  children: [
                    for (final p in gradientPresets)
                      _PresetSwatch(
                        p,
                        selected: g?['preset'] == p.id,
                        onTap: () {
                          setState(() => _custom = false);
                          _apply(makeGradient(p.stops, _angle, preset: p.id));
                        },
                      ),
                  ],
                ),
                if (_custom && stops.isNotEmpty) ...[
                  const Divider(color: Palette.border, height: 22),
                  const Text(
                    'CUSTOM GRADIENT',
                    style: TextStyle(
                      color: Palette.cyan,
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      letterSpacing: 1.6,
                    ),
                  ),
                  const SizedBox(height: 10),
                  LayoutBuilder(
                    builder: (context, box) => SizedBox(
                      height: 30,
                      child: Stack(
                        clipBehavior: Clip.none,
                        children: [
                          Positioned.fill(
                            left: 11,
                            right: 11,
                            child: DecoratedBox(
                              decoration: BoxDecoration(
                                gradient: flutterGradient(stops),
                                borderRadius: BorderRadius.circular(7),
                                border: Border.all(color: Palette.border),
                              ),
                            ),
                          ),
                          for (final (i, s) in stops.indexed)
                            Positioned(
                              left: s.at * (box.maxWidth - 22),
                              top: 4,
                              child: GestureDetector(
                                key: ValueKey('gradient-stop-$i'),
                                onTap: () => setState(() => _stop = i),
                                child: Container(
                                  width: 22,
                                  height: 22,
                                  decoration: BoxDecoration(
                                    color: s.color,
                                    shape: BoxShape.circle,
                                    border: Border.all(
                                      color: i == stop
                                          ? Palette.cyan
                                          : Colors.white,
                                      width: i == stop ? 3 : 2,
                                    ),
                                    boxShadow: i == stop
                                        ? [
                                            BoxShadow(
                                              color: Palette.cyan.withValues(
                                                alpha: .7,
                                              ),
                                              blurRadius: 8,
                                            ),
                                          ]
                                        : null,
                                  ),
                                ),
                              ),
                            ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 6),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          'Stop ${stop + 1} of ${stops.length} · ${(stops[stop].at * 100).round()}%',
                          style: const TextStyle(
                            color: Palette.muted,
                            fontSize: 11,
                          ),
                        ),
                      ),
                      TextButton.icon(
                        key: const ValueKey('gradient-add-stop'),
                        onPressed: stops.length >= 6
                            ? null
                            : () => _addStop(stops),
                        icon: const Icon(Icons.add, size: 15),
                        label: const Text(
                          'Add stop',
                          style: TextStyle(fontSize: 11),
                        ),
                      ),
                      TextButton.icon(
                        key: const ValueKey('gradient-remove-stop'),
                        onPressed: stops.length <= 2
                            ? null
                            : () => _removeStop(stops, stop),
                        icon: const Icon(Icons.remove, size: 15),
                        label: const Text(
                          'Remove',
                          style: TextStyle(fontSize: 11),
                        ),
                      ),
                    ],
                  ),
                  Slider(
                    value: stops[stop].at,
                    activeColor: Palette.cyan,
                    onChanged: (v) {
                      final lo = stop > 0 ? stops[stop - 1].at + .01 : 0.0,
                          hi = stop < stops.length - 1
                              ? stops[stop + 1].at - .01
                              : 1.0;
                      final next = [
                        for (final (i, s) in stops.indexed)
                          i == stop
                              ? GradientStop(s.hex, v.clamp(lo, hi).toDouble())
                              : s,
                      ];
                      _live(makeGradient(next, _angle));
                    },
                    onChangeEnd: (_) => _dragging = false,
                  ),
                  ColorWheel(
                    key: ValueKey('gradient-wheel-$stop'),
                    color: stops[stop].color,
                    onChanged: (color) => _live(
                      makeGradient([
                        for (final (i, s) in stops.indexed)
                          i == stop
                              ? GradientStop(ProjectSync.hex(color), s.at)
                              : s,
                      ], _angle),
                    ),
                    onDone: (_) => _dragging = false,
                  ),
                ],
                const Divider(color: Palette.border, height: 22),
                Center(
                  child: TextButton.icon(
                    key: const ValueKey('gradient-custom'),
                    onPressed: () => _custom
                        ? setState(() => _custom = false)
                        : _startCustom(),
                    icon: const Icon(Icons.add_circle_outline, size: 18),
                    label: Text(
                      _custom ? 'DONE EDITING' : 'CREATE CUSTOM GRADIENT',
                      style: const TextStyle(
                        fontWeight: FontWeight.w800,
                        letterSpacing: 1.3,
                        fontSize: 12,
                      ),
                    ),
                    style: TextButton.styleFrom(foregroundColor: Palette.cyan),
                  ),
                ),
                if (g != null)
                  Center(
                    child: TextButton(
                      key: const ValueKey('gradient-sheet-off'),
                      onPressed: () {
                        setState(() => _custom = false);
                        _apply(null);
                      },
                      child: const Text(
                        'Turn gradient off · solid colour',
                        style: TextStyle(
                          color: Palette.muted,
                          fontSize: 11,
                          decoration: TextDecoration.underline,
                        ),
                      ),
                    ),
                  ),
                const Text(
                  'Select a preset to preview on your garment',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Color(0xff71899a), fontSize: 11),
                ),
              ],
            ),
          ),
        ),
      );
    },
  );
}

class _PresetSwatch extends StatelessWidget {
  const _PresetSwatch(this.p, {required this.selected, required this.onTap});
  final GradientPreset p;
  final bool selected;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) => GestureDetector(
    key: ValueKey('gradient-preset-${p.id}'),
    onTap: onTap,
    child: Column(
      children: [
        Expanded(
          child: Stack(
            clipBehavior: Clip.none,
            children: [
              Positioned.fill(
                child: Container(
                  decoration: BoxDecoration(
                    gradient: flutterGradient(p.stops),
                    borderRadius: BorderRadius.circular(9),
                    border: Border.all(
                      color: selected ? Palette.cyan : Colors.white24,
                      width: selected ? 2 : 1.2,
                    ),
                    boxShadow: selected
                        ? [
                            BoxShadow(
                              color: Palette.cyan.withValues(alpha: .45),
                              blurRadius: 10,
                            ),
                          ]
                        : null,
                  ),
                ),
              ),
              if (selected)
                Positioned(
                  top: -6,
                  right: -6,
                  child: Container(
                    width: 19,
                    height: 19,
                    decoration: BoxDecoration(
                      color: Palette.cyan,
                      shape: BoxShape.circle,
                      boxShadow: [
                        BoxShadow(
                          color: Palette.cyan.withValues(alpha: .7),
                          blurRadius: 6,
                        ),
                      ],
                    ),
                    child: const Icon(
                      Icons.check,
                      size: 13,
                      color: Color(0xff03141c),
                    ),
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 4),
        Text(
          p.name,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            fontSize: 8.5,
            fontWeight: FontWeight.w700,
            letterSpacing: .4,
            color: selected ? Colors.white : const Color(0xffc9dbe4),
          ),
        ),
      ],
    ),
  );
}

class StudioZoneTool extends StatelessWidget {
  const StudioZoneTool(this.c, {super.key});
  final AppController c;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      const SectionLabel('Patterns by garment area'),
      for (final (area, label) in patternAreas(
        c.garment,
        trackStyle: c.trackStyle,
      ))
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: DropdownButtonFormField<String>(
            key: ValueKey('$area-${c.zones[area].hashCode}'),
            initialValue: c.zones[area] ?? '',
            // Fits the narrow panel under the 3D on a 360 px phone.
            isExpanded: true,
            decoration: InputDecoration(labelText: label),
            items: [
              const DropdownMenuItem(
                value: '',
                child: Text('Use whole garment'),
              ),
              const DropdownMenuItem(value: 'None', child: Text('No pattern')),
              for (final pattern in studioPatterns)
                DropdownMenuItem(value: pattern, child: Text(pattern)),
              // One of My patterns put on this area (own_patterns.dart).
              if (isPatternPicture(c.zones[area]))
                DropdownMenuItem(
                  value: c.zones[area],
                  child: const Text('My pattern'),
                ),
            ],
            onChanged: (value) => c.edit(() {
              c.zones = {...c.zones};
              if (value == null || value.isEmpty) {
                c.zones.remove(area);
              } else {
                c.zones[area] = value;
              }
            }),
          ),
        ),
      // The track jacket's style: its stand-up collar or a hood (as the website's TRACK JACKET STYLE).
      if (isTrack(c.garment)) ...[
        const SectionLabel('Track jacket style'),
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: SegmentedButton<String>(
            key: const ValueKey('track-style'),
            // (RUGBYV 2026-11-20: on a track jacket model (flags tjModel, tsJacket) only the stand-up collar: no hood.)
            segments: [
              const ButtonSegment(
                value: 'collar',
                label: Text('Stand-up collar'),
              ),
              if (!_trackModelOn(c.zoneColors))
                const ButtonSegment(value: 'hood', label: Text('Hood')),
            ],
            selected: {_trackModelOn(c.zoneColors) ? 'collar' : c.trackStyle},
            onSelectionChanged: (v) => c.edit(() => c.trackStyle = v.first),
          ),
        ),
      ],
      // Hoodies, the varsity and track jackets: each area's own colour, from the kit's colours (or back to them).
      if (isHoodie(c.garment) ||
          isVarsity(c.garment) ||
          isTrack(c.garment) ||
          isBballShorts(c.garment, c.zoneColors) ||
          isNetballBib(c.garment, c.zoneColors) ||
          isBballSinglet(c.garment, c.zoneColors) ||
          isNetballDress(c.garment)) ...[
        SectionLabel(
          isNetballDress(c.garment)
              ? 'Netball dress area colours'
              : isBballShorts(c.garment, c.zoneColors)
              ? 'Basketball shorts area colours'
              : isNetballBib(c.garment, c.zoneColors)
              ? 'Netball bib area colours'
              : isBballSinglet(c.garment, c.zoneColors)
              ? 'Basketball singlet area colours'
              : isTrack(c.garment)
              ? 'Track jacket area colours'
              : isVarsity(c.garment)
              ? 'Varsity area colours'
              : 'Hoodie area colours',
        ),
        for (final area
            in (isTrack(c.garment)
                    ? trackAreasOf(c.zoneColors, c.trackStyle)
                    : isVarsity(c.garment)
                    ? varsityAreas
                    : isBballShorts(c.garment, c.zoneColors)
                    ? bballAreas
                    : isNetballBib(c.garment, c.zoneColors)
                    ? bibAreas
                    : isBballSinglet(c.garment, c.zoneColors)
                    ? bballSingletAreas
                    : isNetballDress(c.garment)
                    ? dressAreas
                    : hoodieAreas)
                .entries)
          // (the Waterproof Jacket's Zips row: its secondary colour itself, FIXER34 24 Dec)
          if (area.key != 'zip' ||
              c.garment == 'Zip hoodie' ||
              _secondaryRow(c, area.key))
            Row(
              key: ValueKey('area-${area.key}'),
              children: [
                Expanded(
                  child: Text(area.value, style: const TextStyle(fontSize: 12)),
                ),
                for (final color in {
                  c.mainColor,
                  c.secondaryColor,
                  c.accentColor,
                  Colors.white,
                  Colors.black,
                })
                  IconButton(
                    visualDensity: VisualDensity.compact,
                    tooltip: '${area.value}: ${ProjectSync.hex(color)}',
                    icon: Icon(
                      (_secondaryRow(c, area.key)
                                  ? ProjectSync.hex(c.secondaryColor)
                                  : c.zoneColors[area.key]) ==
                              ProjectSync.hex(color)
                          ? Icons.check_circle
                          : Icons.circle,
                      color: color,
                      size: 20,
                    ),
                    onPressed: () => c.edit(() {
                      if (_secondaryRow(c, area.key)) {
                        c.secondaryColor = color;
                      } else {
                        c.zoneColors = {
                          ...c.zoneColors,
                          area.key: ProjectSync.hex(color),
                        };
                      }
                    }),
                  ),
                IconButton(
                  visualDensity: VisualDensity.compact,
                  tooltip: '${area.value}: back to the kit colours',
                  icon: const Icon(Icons.restart_alt, size: 18),
                  onPressed:
                      !_secondaryRow(c, area.key) &&
                          c.zoneColors.containsKey(area.key)
                      ? () => c.edit(
                          () =>
                              c.zoneColors = {...c.zoneColors}
                                ..remove(area.key),
                        )
                      : null,
                ),
              ],
            ),
      ],
    ],
  );
}

/// The 3DEEZI presets, shared by Preset designs and the PRESETS strip over
/// the 3D (client 25 Nov, 652.png): the server's (task 9.148), else the
/// bundled ones (assets/presets.json, pictures in assets/images/presets).
class TeamPresets {
  TeamPresets(this.list, this.bundledIds, {this.offline = false});
  final List list;
  final Set<String> bundledIds;
  final bool offline;

  static Future<List>? _bundled;

  static Future<TeamPresets> load(AppController c) async {
    final bundled = await (_bundled ??= rootBundle
        .loadString('assets/presets.json')
        .then((text) => jsonDecode(text) as List));
    final ids = {for (final p in bundled.cast<Map>()) '${p['id']}'};
    try {
      if (c.api.configured) {
        final remote = await c.api.presets().timeout(
          const Duration(seconds: 10),
        );
        if (remote.isNotEmpty) return TeamPresets(remote, ids);
      }
    } on Object {
      // Offline or slow: the bundled presets, with a note.
      return TeamPresets(bundled, ids, offline: true);
    }
    return TeamPresets(bundled, ids);
  }

  /// A design picture preset with no sport (the polo collection, PRESETS2
  /// 2026-11-24): only on its own garment, any sport.
  static bool ownGarment(Map p) {
    final d = p['design'];
    final layout = d is Map ? d['layout'] : null;
    return p['sport'] == null &&
        p['garment'] != null &&
        layout is Map &&
        layout['kind'] == 'drawing';
  }

  /// A sport's own presets (the Rugby League design pictures, PRESETRL
  /// 2026-11-19) only on that sport (and, with a garment, on it or the
  /// sport's full kit).
  static bool forKit(AppController c, Map p) {
    final sportId = ProjectSync.sports[c.sport];
    final garmentId = ProjectSync.garments[c.garment];
    bool fitsKit(Map p) {
      final g = p['garment'];
      return g == null ||
          g == garmentId ||
          (garmentId == 'fullkit' && g == 'jersey');
    }

    return p['sport'] != null
        ? p['sport'] == sportId && fitsKit(p)
        : ownGarment(p) && p['garment'] == garmentId;
  }

  /// The 3DEEZI presets for every kit.
  static bool general(Map p) => p['sport'] == null && !ownGarment(p);

  /// This kit's presets: its own first, then the 3DEEZI ones.
  List<Map> shownFor(AppController c) {
    final all = list.cast<Map>();
    return [
      for (final p in all)
        if (forKit(c, p)) p,
      for (final p in all)
        if (general(p)) p,
    ];
  }

  /// A preset's picture: the bundled one, the saved still, or its colours.
  /// With the kit [c], a 3DEEZI preset for every kit shows on the kit's own
  /// 3D model (client 11 Dec: a basketball singlet on the Basketball kit, not
  /// a T-shirt): presets/kits/<model>_<id>.webp (model_flags.dart
  /// presetPictureKey), else on its plain garment. Client 29 Dec: on every
  /// garment (the Netball dress showed T-shirts): a model without its pictures
  /// shows the preset's colours, never the T-shirt picture, and so does a
  /// picture while it loads (viewer/recipe/preset-pictures.cjs makes them).
  /// A preset saved by hand (user 30 Dec: "Correct model should show in 'All
  /// designs'"): see [handSaved].
  Widget image(Map preset, [AppController? c]) {
    final id = '${preset['id']}';
    final thumb = preset['thumbnail'];
    if (c != null && !bundledIds.contains(id) && handSaved(preset)) {
      return handSavedImage(
        preset,
        presetPictureKey(viewerGarmentOf(c.garment), c.zoneColors),
      );
    }
    if (bundledIds.contains(id)) {
      Widget bundled() => Image.asset(
        'assets/images/presets/$id.webp',
        fit: BoxFit.cover,
        errorBuilder: (_, _, _) => swatch(preset),
      );
      if (c == null || !general(preset)) return bundled();
      final garment = viewerGarmentOf(c.garment);
      final model = presetPictureKey(garment, c.zoneColors);
      Widget colours() => swatch(preset);
      Widget kit(String name, Widget Function() otherwise) => Image.asset(
        'assets/images/presets/kits/${name}_$id.webp',
        key: ValueKey('preset-picture-${name}_$id'),
        fit: BoxFit.cover,
        frameBuilder: (_, child, frame, sync) =>
            frame == null && !sync ? colours() : child,
        errorBuilder: (_, _, _) => otherwise(),
      );
      return kit(
        model,
        () => model == garment ? colours() : kit(garment, colours),
      );
    }
    if (thumb is String && thumb.startsWith('data:')) {
      try {
        return Image.memory(
          base64Decode(thumb.substring(thumb.indexOf(',') + 1)),
          fit: BoxFit.cover,
        );
      } on Object {
        // The colours below.
      }
    } else if (thumb is String && thumb.startsWith('http')) {
      return Image.network(
        thumb,
        fit: BoxFit.cover,
        errorBuilder: (_, _, _) => swatch(preset),
      );
    }
    return swatch(preset);
  }

  /// A preset saved by hand (a customer's own, or a 3DEEZI one saved in the
  /// website's Studio): it carries its still or its pictures for everyone.
  static bool handSaved(Map preset) {
    final thumb = preset['thumbnail'];
    return preset['mine'] == true ||
        preset.containsKey('pictures') ||
        (thumb is String && thumb.startsWith('data:'));
  }

  /// The 3D model a preset was saved on (its garment and model flags).
  static String savedOn(Map preset) {
    final d = (preset['design'] as Map?) ?? const {};
    final zc = d['zoneColors'];
    return presetPictureKey(
      '${d['garment'] ?? preset['garment'] ?? 'jersey'}',
      {
        if (zc is Map)
          for (final e in zc.entries)
            if (e.value is String) '${e.key}': e.value as String,
      },
    );
  }

  /// A preset saved by hand on the open 3D model [model]: its picture for
  /// everyone there (a 3DEEZI one, drawn in a staff member's computer browser:
  /// website PresetController::picture), else its own still when it was saved
  /// on this model, else its colours: never the still of another garment.
  static Widget handSavedImage(Map preset, String model) {
    final pictures = preset['pictures'];
    final shared = pictures is Map ? pictures[model] : null;
    if (shared is String && shared.startsWith('http')) {
      return Image.network(
        shared,
        key: ValueKey('preset-shared-${preset['id']}-$model'),
        fit: BoxFit.cover,
        frameBuilder: (_, child, frame, sync) =>
            frame == null && !sync ? swatch(preset) : child,
        errorBuilder: (_, _, _) => swatch(preset),
      );
    }
    final thumb = preset['thumbnail'];
    if (savedOn(preset) == model && thumb is String) {
      try {
        if (thumb.startsWith('data:')) {
          return Image.memory(
            base64Decode(thumb.substring(thumb.indexOf(',') + 1)),
            fit: BoxFit.cover,
            errorBuilder: (_, _, _) => swatch(preset),
          );
        }
        if (thumb.startsWith('http')) {
          return Image.network(
            thumb,
            fit: BoxFit.cover,
            errorBuilder: (_, _, _) => swatch(preset),
          );
        }
      } on Object {
        // The colours below.
      }
    }
    return swatch(preset);
  }

  static Widget swatch(Map preset) {
    final d = (preset['design'] as Map?) ?? const {};
    Color col(Object? v) => Color(
      int.tryParse('ff${'$v'.replaceAll('#', '')}', radix: 16) ?? 0xff10202c,
    );
    return DecoratedBox(
      decoration: BoxDecoration(
        gradient: LinearGradient(colors: [col(d['main']), col(d['secondary'])]),
      ),
    );
  }
}

/// Puts a preset on the kit (YOUR DESIGN kept first), with its note.
Future<void> applyStudioPreset(
  BuildContext context,
  AppController c,
  String name,
  Map<String, dynamic> design, {
  String? id,
}) async {
  await c.captureOwnThumb();
  if (!context.mounted) return;
  final on = c.layout;
  final replaced = on == null
      ? null
      : on['kind'] == 'drawing'
      ? 'design picture'
      : 'print layout';
  c.applyPreset(design, id: id);
  showToast(
    context,
    replaced == null
        ? '$name applied. Your logos and player details are preserved.'
        : '$name applied in place of your $replaced: Undo, or Artwork › '
              '${replaced == 'design picture' ? 'My design picture' : 'Factory print layout'}, '
              'puts it back.',
  );
}

class StudioPresetsTool extends StatefulWidget {
  const StudioPresetsTool(this.c, {super.key});
  final AppController c;
  @override
  State<StudioPresetsTool> createState() => _StudioPresetsToolState();
}

/// "Preset designs": ready-made looks (All), the user's saved kits (My
/// designs) and starred presets (Favourites), as on the website.
class _StudioPresetsToolState extends State<StudioPresetsTool> {
  /// The 3DEEZI presets from the server (task 9.148), else the bundled ones.
  late final Future<List> _presets = _loadTeam();

  /// MY PRESETS: the signed-in user's private presets (null: not loaded).
  List<Map<String, dynamic>>? _mine;
  TeamPresets _team = TeamPresets(const [], const {});
  bool _saving = false;
  bool get _offline => _team.offline;

  /// A 3D still at most [size] px wide (the website's 360 px preview).
  static Future<Uint8List?> _shrink(Uint8List? png, int size) async {
    if (png == null) return null;
    final codec = await ui.instantiateImageCodec(png, targetWidth: size);
    final frame = await codec.getNextFrame();
    final data = await frame.image.toByteData(format: ui.ImageByteFormat.png);
    frame.image.dispose();
    return data?.buffer.asUint8List() ?? png;
  }

  Future<List> _loadTeam() async {
    _team = await TeamPresets.load(c);
    return _team.list;
  }

  Future<void> _loadMine() async {
    if (!c.signedIn) return;
    try {
      final mine = await c.api.myPresets().timeout(const Duration(seconds: 10));
      if (mounted) setState(() => _mine = mine);
    } on Object {
      if (mounted) setState(() => _mine = const []);
    }
  }

  Future<String?> _askName(String title, String initial) {
    final field = TextEditingController(text: initial);
    return showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(title),
        content: TextField(
          controller: field,
          autofocus: true,
          maxLength: 120,
          decoration: const InputDecoration(hintText: 'Preset name'),
          onSubmitted: (v) => Navigator.pop(context, v.trim()),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, field.text.trim()),
            child: const Text('Save'),
          ),
        ],
      ),
    ).whenComplete(field.dispose);
  }

  /// "Save as my preset": the current design, a 3D still and a name; only
  /// this user sees it.
  Future<void> _saveMine() async {
    final name = await _askName('Save as my preset', '');
    if (name == null || name.isEmpty || !mounted) return;
    setState(() => _saving = true);
    try {
      Uint8List? still;
      try {
        still = await _shrink(await c.captureMockup?.call('Front'), 360);
      } on Object {
        // Saved without a still.
      }
      final design = ProjectSync.toServer(
        Project(
          title: name,
          sport: c.sport,
          garment: c.garment,
          mode: c.mode,
          kit: c.kit,
          updated: DateTime.now(),
        ),
      )['design'];
      final saved = await c.api.savePreset({
        'name': name,
        'design': design,
        'thumbnail': ProjectSync.dataUrl(still),
      });
      if (!mounted) return;
      setState(() => _mine = [saved, ...?_mine]);
      showToast(context, '$name saved in My presets.');
    } on Object catch (e) {
      if (mounted) showToast(context, '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _renameMine(Map<String, dynamic> preset) async {
    final name = await _askName('Rename preset', '${preset['name']}');
    if (name == null || name.isEmpty || name == preset['name']) return;
    try {
      final saved = await c.api.renamePreset(preset['key'] as int, name);
      if (mounted) {
        setState(
          () => _mine = [
            for (final p in _mine ?? <Map<String, dynamic>>[])
              p['key'] == saved['key'] ? saved : p,
          ],
        );
      }
    } on Object catch (e) {
      if (mounted) showToast(context, '$e');
    }
  }

  Future<void> _deleteMine(Map<String, dynamic> preset) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Delete preset?'),
        content: Text('Delete "${preset['name']}"?'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await c.api.deletePreset(preset['key'] as int);
      if (!mounted) return;
      setState(
        () => _mine = [
          for (final p in _mine ?? <Map<String, dynamic>>[])
            if (p['key'] != preset['key']) p,
        ],
      );
      showToast(context, '${preset['name']} deleted.');
    } on Object catch (e) {
      if (mounted) showToast(context, '$e');
    }
  }

  Widget _presetCard(Map preset, {bool mine = false}) {
    final card = _card(
      image: _team.image(preset, c),
      title: '${preset['name']}',
      subtitle: mine
          ? 'My preset'
          : (preset['design'] as Map)['layout'] != null
          ? 'Design picture'
          : (preset['design'] as Map)['pattern'] as String? ?? '',
      favouriteId: '${preset['id']}',
      onTap: () => _apply(
        '${preset['name']}',
        (preset['design'] as Map).cast<String, dynamic>(),
        id: mine ? null : '${preset['id']}',
      ),
    );
    if (!mine) return card;
    final p = preset.cast<String, dynamic>();
    // (expand: the card fills its place as before, and _grid can measure it.)
    return Stack(
      fit: StackFit.expand,
      children: [
        card,
        Positioned(
          right: 2,
          top: 2,
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              IconButton(
                visualDensity: VisualDensity.compact,
                tooltip: 'Rename ${preset['name']}',
                style: IconButton.styleFrom(
                  backgroundColor: const Color(0xcc05101a),
                ),
                onPressed: () => _renameMine(p),
                icon: const Icon(Icons.edit_outlined, size: 16),
              ),
              IconButton(
                visualDensity: VisualDensity.compact,
                tooltip: 'Delete ${preset['name']}',
                style: IconButton.styleFrom(
                  backgroundColor: const Color(0xcc05101a),
                ),
                onPressed: () => _deleteMine(p),
                icon: const Icon(Icons.delete_outline_rounded, size: 16),
              ),
            ],
          ),
        ),
      ],
    );
  }

  static const _groupStyle = TextStyle(
    fontSize: 10.5,
    letterSpacing: 1.6,
    fontWeight: FontWeight.w700,
    color: Palette.cyan,
  );
  static const _favouritesKey = '3deezi.favouritePresets';
  int _tab = 0;
  String _query = '';
  Set<String> _favourites = {};

  AppController get c => widget.c;

  @override
  void initState() {
    super.initState();
    _loadMine();
    SharedPreferences.getInstance()
        .then((p) {
          if (mounted) {
            setState(
              () =>
                  _favourites = (p.getStringList(_favouritesKey) ?? []).toSet(),
            );
          }
        })
        .catchError((Object _) {});
  }

  void _toggle(String id) {
    setState(
      () => _favourites.contains(id)
          ? _favourites.remove(id)
          : _favourites.add(id),
    );
    SharedPreferences.getInstance()
        .then((p) => p.setStringList(_favouritesKey, _favourites.toList()))
        .catchError((Object _) => false);
  }

  Future<void> _apply(String name, Map<String, dynamic> design, {String? id}) =>
      applyStudioPreset(context, c, name, design, id: id);

  /// YOUR DESIGN, first in All designs and My designs.
  List<Widget> _own() {
    final own = c.ownKit;
    if (own == null || !'your design'.contains(_query.toLowerCase())) {
      return const [];
    }
    final thumb = c.ownThumb;
    return [
      Stack(
        children: [
          _card(
            image: thumb != null
                ? Image.memory(thumb, fit: BoxFit.cover)
                : DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        colors: [own.mainColor, own.secondaryColor],
                      ),
                    ),
                  ),
            title: 'YOUR DESIGN',
            subtitle: own.layout == null
                ? 'Your own kit'
                : own.layout!['kind'] == 'drawing'
                ? 'Design picture'
                : 'Print layout',
            onTap: () {
              c.restoreOwn();
              showToast(
                context,
                'Your design is back on the kit. Undo returns to the preset.',
              );
            },
          ),
          if (c.ownOn)
            const Positioned(
              right: 6,
              top: 6,
              child: Icon(Icons.check_circle, color: Palette.cyan, size: 18),
            ),
        ],
      ),
    ];
  }

  Widget _card({
    required Widget image,
    required String title,
    required String subtitle,
    required VoidCallback onTap,
    String? favouriteId,
  }) => GlowCard(
    glow: false,
    radius: 12,
    onTap: onTap,
    child: Stack(
      children: [
        Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            AspectRatio(aspectRatio: 1, child: image),
            Padding(
              padding: const EdgeInsets.fromLTRB(8, 6, 8, 8),
              child: Column(
                children: [
                  Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  Text(
                    subtitle,
                    style: const TextStyle(
                      fontSize: 10.5,
                      color: Palette.muted,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
        if (favouriteId != null)
          Positioned(
            left: 4,
            top: 4,
            child: IconButton(
              visualDensity: VisualDensity.compact,
              style: IconButton.styleFrom(
                backgroundColor: const Color(0xcc05101a),
              ),
              tooltip: _favourites.contains(favouriteId)
                  ? 'Remove from favourites'
                  : 'Add to favourites',
              onPressed: () => _toggle(favouriteId),
              icon: Icon(
                _favourites.contains(favouriteId)
                    ? Icons.star_rounded
                    : Icons.star_border_rounded,
                size: 18,
                color: _favourites.contains(favouriteId)
                    ? const Color(0xffffc52f)
                    : Colors.white70,
              ),
            ),
          ),
      ],
    ),
  );

  /// Two cards a row, each as tall as before (width / .74); a row grows only
  /// when a card's words need more room (a 320 px phone, large text), so no
  /// card runs past its place (user 30 Dec, APP-SMALL-PHONE-PRESETS).
  Widget _grid(List<Widget> children) => LayoutBuilder(
    builder: (context, box) {
      final width = (box.maxWidth - 10) / 2;
      Widget cell(int i) => i < children.length
          ? ConstrainedBox(
              constraints: BoxConstraints(minHeight: width / .74),
              child: children[i],
            )
          : const SizedBox();
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (var i = 0; i < children.length; i += 2) ...[
            if (i > 0) const SizedBox(height: 10),
            IntrinsicHeight(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Expanded(child: cell(i)),
                  const SizedBox(width: 10),
                  Expanded(child: cell(i + 1)),
                ],
              ),
            ),
          ],
        ],
      );
    },
  );

  @override
  Widget build(BuildContext context) {
    final q = _query.toLowerCase();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const ScreenTitle('PRESET DESIGNS', size: 20, align: TextAlign.left),
        const SizedBox(height: 10),
        Row(
          children: [
            for (final (i, label) in const [
              'All designs',
              'My designs',
              'Favourites',
            ].indexed) ...[
              Expanded(
                child: ActionChipPill(
                  label,
                  selected: _tab == i,
                  onTap: () => setState(() => _tab = i),
                  // (FIXER40 28 Dec) never past the pill's round ends.
                  shrink: true,
                ),
              ),
              if (i < 2) const SizedBox(width: 6),
            ],
          ],
        ),
        const SizedBox(height: 10),
        if (c.signedIn)
          Align(
            alignment: Alignment.centerLeft,
            child: ActionChipPill(
              _saving ? 'Saving…' : 'Save as my preset',
              onTap: _saving ? null : _saveMine,
            ),
          )
        else
          const Text(
            'Sign in to save your own presets.',
            style: TextStyle(color: Palette.muted, fontSize: 12),
          ),
        const SizedBox(height: 10),
        TextField(
          onChanged: (v) => setState(() => _query = v),
          decoration: const InputDecoration(
            hintText: 'Search designs',
            prefixIcon: Icon(Icons.search_rounded, size: 18),
            isDense: true,
          ),
        ),
        const SizedBox(height: 12),
        if (_tab == 1)
          Builder(
            builder: (context) {
              final mine = c.projects
                  .where((p) => p.title.toLowerCase().contains(q))
                  .toList();
              if (mine.isEmpty) {
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (c.ownKit != null) _grid(_own()),
                    const Text(
                      'No saved designs yet. Save a kit and it appears here.',
                      style: TextStyle(color: Palette.muted),
                    ),
                  ],
                );
              }
              return _grid([
                ..._own(),
                for (final p in mine)
                  _card(
                    image: p.thumbnail != null || p.asset != null
                        ? artImage(bytes: p.thumbnail, asset: p.asset)
                        : DecoratedBox(
                            decoration: BoxDecoration(
                              gradient: LinearGradient(
                                colors: [p.kit.mainColor, p.kit.secondaryColor],
                              ),
                            ),
                          ),
                    title: p.title,
                    subtitle: 'Version ${p.version}',
                    onTap: () => _apply(p.title, {
                      'main': ProjectSync.hex(p.kit.mainColor),
                      'secondary': ProjectSync.hex(p.kit.secondaryColor),
                      'accent': ProjectSync.hex(p.kit.accentColor),
                      'pattern': p.kit.pattern,
                      'gradient': p.kit.gradient,
                      'zones': p.kit.zones,
                    }),
                  ),
              ]);
            },
          )
        else
          FutureBuilder<List>(
            future: _presets,
            builder: (context, snapshot) {
              if (snapshot.hasError)
                return const Text('Presets could not be loaded.');
              if (!snapshot.hasData)
                return const Center(child: CircularProgressIndicator());
              bool shows(Map preset) =>
                  (_tab == 0 || _favourites.contains(preset['id'])) &&
                  '${preset['name']} ${preset['description']}'
                      .toLowerCase()
                      .contains(q);
              // A sport's (or garment's) own presets in their own group
              // first (TeamPresets.forKit).
              final all = snapshot.data!.cast<Map>();
              final sportShown = [
                for (final p in all)
                  if (TeamPresets.forKit(c, p) && shows(p)) p,
              ];
              final shown = [
                for (final p in all)
                  if (TeamPresets.general(p) && shows(p)) p,
              ];
              final note = _offline
                  ? const Padding(
                      padding: EdgeInsets.only(bottom: 8),
                      child: Text(
                        'The server did not answer: showing the built-in presets.',
                        style: TextStyle(color: Palette.muted, fontSize: 11),
                      ),
                    )
                  : null;
              final shownMine = (_mine ?? const <Map<String, dynamic>>[])
                  .where(shows)
                  .toList();
              if (shown.isEmpty && shownMine.isEmpty && sportShown.isEmpty) {
                return Text(
                  _tab == 2
                      ? 'Tap the star on any design to keep it here.'
                      : 'No designs match your search.',
                  style: const TextStyle(color: Palette.muted),
                );
              }
              // My presets first (with YOUR DESIGN), then the 3DEEZI presets.
              final own = _tab == 0 ? _own() : const <Widget>[];
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  ?note,
                  if (shownMine.isNotEmpty) ...[
                    const Text('MY PRESETS', style: _groupStyle),
                    const SizedBox(height: 8),
                  ],
                  if (own.isNotEmpty || shownMine.isNotEmpty)
                    _grid([
                      ...own,
                      for (final p in shownMine) _presetCard(p, mine: true),
                    ]),
                  if (sportShown.isNotEmpty) ...[
                    const SizedBox(height: 12),
                    Text(
                      '${c.sport.toUpperCase()} PRESETS',
                      style: _groupStyle,
                    ),
                    const SizedBox(height: 8),
                    _grid([for (final p in sportShown) _presetCard(p)]),
                  ],
                  if (shown.isNotEmpty) ...[
                    const SizedBox(height: 12),
                    const Text('3DEEZI PRESETS', style: _groupStyle),
                    const SizedBox(height: 8),
                    _grid([for (final p in shown) _presetCard(p)]),
                  ],
                ],
              );
            },
          ),
      ],
    );
  }
}
