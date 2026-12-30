import 'dart:async';
import 'dart:convert' show base64Encode;
import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/scheduler.dart';

import '../accessory_art.dart'
    show accessoryFrontLayer, isAccessory, wantsPictureOnKit;
import '../ai_service.dart';
import '../api_client.dart' show ApiException;
import '../own_patterns.dart';
import '../app_controller.dart';
import '../assist.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../design_document.dart'
    show
        bballAreas,
        dressAreas,
        hoodieAreas,
        isBballShorts,
        isHoodie,
        isNetballDress,
        isTrack,
        isVarsity,
        studioPatterns,
        trackAreasOf,
        varsityAreas;
import '../export_service.dart';
import '../part_editing.dart' show PartEditing, partLabel, partPiece, partsOf;
import '../player_shot.dart';
import '../project_sync.dart';
import '../sports_catalog.dart'
    show GarmentTile, garmentIds, sportNamed, tileLook;
import '../widgets/bubble_page.dart' show BubblePage, BubbleCornerPill;
import '../widgets/drag_tray.dart';
import '../widgets/preset_strip.dart';
import '../widgets/flow_ui.dart';
import '../widgets/kit_viewer_3d.dart';
import '../widgets/patterns_panel.dart';
import '../widgets/part_panel.dart';
import '../widgets/showroom.dart';
import '../widgets/garment_style_tool.dart';
import '../widgets/studio_tools.dart';
import '../widgets/ui.dart';
import '../widgets/word_look.dart';
import 'create_home.dart'
    show GarmentScreen, comingSoonGarments, garmentTiles, isTracksuit;

const _swatches = <Color>[
  Color(0xff0b1016),
  Color(0xffeaf7ff),
  Color(0xff9aa6b2),
  Color(0xff10233f),
  Color(0xff157cdd),
  Color(0xff00c2cc),
  Color(0xffe92137),
  Color(0xffff7a0a),
  Color(0xffffc52f),
  Color(0xff169f67),
  Color(0xff8155c8),
  Color(0xffea4aab),
];

/// 10 · Design Studio: live 3D kit, tools, AI assist.
class DesignStudioScreen extends StatefulWidget {
  const DesignStudioScreen(this.c, {super.key});
  final AppController c;
  @override
  State<DesignStudioScreen> createState() => _DesignStudioScreenState();
}

class _DesignStudioScreenState extends State<DesignStudioScreen> {
  final _prompt = TextEditingController();
  String? _busy;

  /// A reference image attached to the next request.
  Uint8List? _askImage;
  bool _preview = false;

  /// The "Drag to kit" tray of assets and patterns.
  bool _tray = false;

  /// Ask 3DEEZI (the AI prompt bar and its quick asks) open over the 3D's
  /// foot (client 2026-11-18, 606.png: the kit as big as the screen allows).
  bool _asking = false;

  /// The heights of the panel open over the 3D's foot and of the tool row
  /// under it: Front / Back / Side and the round Assist button sit above them.
  double _overlayH = 0, _toolH = 0;

  /// A thumbnail held in the Patterns panel (client 607): the panel shrinks
  /// to one line while it is dragged onto the kit.
  bool _patternDrag = false;
  final _stageKey = GlobalKey();
  final _viewerKey = GlobalKey();

  /// The tool open in the panel under the 3D, or null.
  String? _panel;

  /// The Colours panel also shows Fabric type and Gradient fill.
  bool _more = false;

  /// The part the Part panel edits (task 9.134) and where it was tapped on
  /// the kit ({part, side, x, y}: a new logo or text goes there).
  String? _partKey;
  Map<String, dynamic>? _partAt;

  /// Task 9.137: the pattern tap that opened Colours (it starts on the
  /// pattern colour), and a counter that opens the Part panel's PATTERN tab
  /// (a pattern tap while it is open).
  Map<String, dynamic>? _colourPick;
  int? _partTab;

  AppController get c => widget.c;
  bool get _live3d => c.show3d && KitViewer3D.supported;
  late final AssistRunner _assistRunner = _assist;

  @override
  void initState() {
    super.initState();
    AssistBridge.register('studio', _assistRunner);
    // My patterns (Patterns and the Drag to kit row), from the account.
    unawaited(c.loadOwnPatterns().catchError((Object _) {}));
    // A design opened on a model tile shows that model (571.png): now and
    // whenever another design is opened here.
    c.addListener(_tileModel);
    scheduleMicrotask(_tileModel);
    // Export > "3D Video" brought us here to record one turn: record it, then
    // go back to Export. Any other opening drops an older video, so Export
    // never saves a turn of an earlier design.
    if (c.turnVideoWanted) {
      c.turnVideoWanted = false;
      WidgetsBinding.instance.addPostFrameCallback((_) => _recordForExport());
    } else {
      c.studioTurnVideo = null;
    }
  }

  Future<void> _recordForExport() async {
    if (!mounted) return;
    setState(() => _busy = 'Making your 3D video…');
    StudioTurnVideo? video;
    try {
      video = await c.recordTurnVideo?.call();
    } catch (_) {}
    c.studioTurnVideo = video;
    c.turnVideoMade = true;
    if (!mounted) return;
    setState(() => _busy = null);
    c.returnTo(AppScreen.export);
  }

  void _tileModel() => scheduleMicrotask(() {
    if (mounted) c.applyTileModel();
  });

  @override
  void dispose() {
    _moveTimer?.cancel();
    c.removeListener(_tileModel);
    AssistBridge.unregister('studio', _assistRunner);
    if (c.closeStudioPanel == _closePanel) c.closeStudioPanel = null;
    if (c.partPick == _onPartPick) {
      c.partPick = null;
      // After this frame: the Studio goes while the app rebuilds.
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (c.partPick == null) c.setPartPick(null);
      });
    }
    _prompt.dispose();
    super.dispose();
  }

  /// 3DEEZI ASSIST commands: turn the kit, open a tool, switch the garment or
  /// the 2D panels. Returns what was done.
  Future<String> _assist(String action, String value) async {
    switch (action) {
      case 'view':
        if (value == '360')
          throw AssistError(
            'The app has Front, Side and Back views (no 360° view).',
          );
        final view = const {
          'front': 'Front',
          'side': 'Side',
          'back': 'Back',
        }[value];
        if (view == null)
          throw AssistError('The views are front, side and back.');
        if (c.boardMode) c.update(() => c.boardMode = false);
        final error = await c.showView(view);
        if (error != null) throw AssistError(error);
        return '$view view';
      case 'panel':
        if (value == 'ai')
          throw AssistError(
            'Type your change in the "Ask 3DEEZI to change anything" bar.',
          );
        if (value == 'close') {
          Navigator.of(context).popUntil((route) => route.isFirst);
          _closePanel();
          return 'Panel closed';
        }
        final tool = const {
          'colours': 'Colours',
          'patterns': 'Patterns',
          'logos': 'Artwork',
          'text': 'Text',
          'numbers': 'Text',
          'garment': 'Garment',
          'style': 'Style',
          'presets': 'Presets',
        }[value];
        if (tool == null) throw AssistError('There is no such Studio panel.');
        Navigator.of(context).popUntil((route) => route.isFirst);
        _openTool(tool);
        return '$tool panel open';
      case 'garment':
        final name = ProjectSync.garments.entries
            .where((e) => e.value == value)
            .firstOrNull
            ?.key;
        if (name == null) throw AssistError('That garment is not available.');
        c.edit(() => c.garment = name);
        return 'Garment: $name';
      case 'board':
        if (!KitViewer3D.supported)
          throw AssistError('2D panels are not available here.');
        c.update(() => c.boardMode = value == '2d');
        return value == '2d' ? '2D print panels' : '3D view';
      case 'export':
        final kind = const {
          'png': ExportKind.mockup,
          'front-back': ExportKind.frontBack,
          'pdf': ExportKind.pdf,
        }[value];
        if (kind == null) {
          throw AssistError(
            'The app exports the 3D mockup, Front & back, high resolution, social, '
            'design pack and PDF design sheet from Export.',
          );
        }
        await c.captureViews(panels: kind == ExportKind.pdf);
        return exportDesign(c, kind);
      case 'design':
        // Direct edits, as in the tools: number, name, wordmark, colours, pattern.
        final said = <String>[];
        final changes = <VoidCallback>[];
        for (final pair in value.split(',').map((x) => x.trim())) {
          if (pair.isEmpty) continue;
          final i = pair.indexOf('=');
          final key = i < 0 ? pair : pair.substring(0, i);
          final v = i < 0 ? '' : pair.substring(i + 1).trim();
          switch (key) {
            case 'number':
              final n = v.replaceAll(RegExp(r'\D'), '');
              if (n.isEmpty) throw AssistError('The number needs digits.');
              final digits = n.substring(0, n.length.clamp(0, 3));
              changes.add(() => c.number = digits);
              said.add('number $digits');
            case 'name':
              final name = v.toUpperCase();
              changes.add(() => c.backName = name);
              said.add('name $name');
            case 'wordmark':
              final text = v.toUpperCase();
              changes.add(() => c.logoText = text);
              said.add('wordmark $text');
            case 'main' || 'secondary' || 'accent':
              final m = RegExp(r'^#?([0-9a-fA-F]{6})$').firstMatch(v);
              if (m == null) throw AssistError('"$v" is not a colour I know.');
              final colour = Color(0xff000000 | int.parse(m[1]!, radix: 16));
              changes.add(
                () => switch (key) {
                  'main' => c.mainColor = colour,
                  'secondary' => c.secondaryColor = colour,
                  _ => c.accentColor = colour,
                },
              );
              said.add('$key #${m[1]}');
            case 'pattern':
              final name = studioPatterns
                  .where((p) => p.toLowerCase() == v.toLowerCase())
                  .firstOrNull;
              final pattern =
                  name ?? (v.toLowerCase() == 'none' ? 'Solid' : null);
              if (pattern == null) {
                throw AssistError(
                  'Patterns are: ${studioPatterns.join(', ')}.',
                );
              }
              changes.add(() => c.pattern = pattern);
              said.add('pattern $pattern');
            case 'patternColor':
              said.add('pattern colour (not in the app)');
            default:
              throw AssistError('I can\'t set "$key" here.');
          }
        }
        if (changes.isEmpty) throw AssistError('Nothing to change.');
        c.edit(() {
          for (final change in changes) {
            change();
          }
        });
        return 'Changed ${said.join(', ')}';
      case 'studioAi':
        // Anything else about the kit's look: the Studio AI, as if typed in
        // the "Ask 3DEEZI" bar.
        if (!AiService.enabled) {
          throw AssistError('AI is not set up in this build.');
        }
        return 'Studio AI: ${await c.askAi(value)}';
    }
    throw AssistError("The Studio can't do that.");
  }

  // ---------- AI
  Future<void> _ask(String change) async {
    if (!AiService.enabled) return _offline(change);
    setState(() => _busy = 'Updating your design…');
    final image = _askImage;
    setState(() => _askImage = null);
    try {
      final reply = await c.askAi(change, image: image);
      if (!mounted) return;
      showToast(context, reply);
      // Keep the photoreal render in step, in the background.
      final base = c.renderFront, current = c.spec;
      if (base != null && current != null) {
        setState(() => _busy = 'Refreshing AI render…');
        final spec = DesignSpec(
          designName: current.designName,
          detected: current.detected,
          summary: current.summary,
          findings: current.findings,
          mainColor: c.mainColor,
          secondaryColor: c.secondaryColor,
          accentColor: c.accentColor,
          pattern: c.pattern,
          fabric: c.fabric,
          logoText: c.logoText,
          renderPrompt:
              '${current.renderPrompt} Then apply this change: $change.',
          patternMotif: current.patternMotif,
          sport: current.sport,
          garment: current.garment,
        );
        final image = await c.ai.reviseRender(base, spec);
        if (!mounted) return;
        c.update(() {
          c.renderFront = image;
          c.renderBack = null;
          c.artwork.add(image);
        });
      }
    } on AiException catch (e) {
      if (mounted) showToast(context, e.message);
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  /// Without an API key: simple local interpretations of common requests.
  void _offline(String change) {
    final lower = change.toLowerCase();
    const named = {
      'black': Color(0xff0b1016),
      'white': Color(0xffeaf7ff),
      'red': Color(0xffe92137),
      'blue': Color(0xff157cdd),
      'navy': Color(0xff10233f),
      'gold': Color(0xffffc52f),
      'yellow': Color(0xffffc52f),
      'green': Color(0xff169f67),
      'purple': Color(0xff8155c8),
      'pink': Color(0xffea4aab),
      'orange': Color(0xffff7a0a),
      'teal': Color(0xff00c2cc),
      'cyan': Color(0xff00c2cc),
    };
    final hit = named.entries.where((e) => lower.contains(e.key)).toList();
    c.edit(() {
      if (lower.contains('collar') && hit.isNotEmpty) {
        c.secondaryColor = hit.first.value;
      } else if (hit.isNotEmpty) {
        c.mainColor = hit.first.value;
        if (hit.length > 1) c.secondaryColor = hit[1].value;
      }
      if (lower.contains('stripe')) c.pattern = 'Stripes';
      if (lower.contains('chevron')) c.pattern = 'Chevron';
      if (lower.contains('plain') || lower.contains('solid'))
        c.pattern = 'Solid';
    });
    showToast(context, 'Design updated (demo mode).');
  }

  Future<void> _newPattern() async {
    if (!AiService.enabled) {
      const order = ['Velocity', 'Chevron', 'Stripes', 'Solid'];
      c.edit(() => c.pattern = order[(order.indexOf(c.pattern) + 1) % 4]);
      return;
    }
    setState(() => _busy = 'Designing a new pattern…');
    try {
      final tile = await c.ai.generatePattern(
        c.spec?.patternMotif.isNotEmpty == true
            ? c.spec!.patternMotif
            : 'bold geometric ${c.pattern.toLowerCase()} motif for ${c.sport}',
      );
      if (!mounted) return;
      c.aiPatterns.add(tile);
      c.edit(() => c.patternTile = tile);
      showToast(context, 'New AI pattern applied.');
    } on AiException catch (e) {
      if (mounted) showToast(context, e.message);
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  Future<void> _addSponsor() async {
    final bytes = await pickPhoto(context);
    if (bytes == null) return;
    c.logos.add(bytes);
    c.edit(() => c.sponsorImage = bytes);
    if (mounted) showToast(context, 'Sponsor placed on the front.');
  }

  /// Patterns › Upload pattern: a picture kept with the account (website too)
  /// and put on the front of the kit as a picture, selected (client 23 Dec).
  Future<void> _uploadPattern() async {
    if (!c.signedIn) {
      showToast(context, 'Sign in to upload your own pattern.');
      return;
    }
    final bytes = await pickPhoto(context);
    if (bytes == null || !mounted) return;
    setState(() => _busy = 'Uploading your pattern…');
    try {
      final n = (c.ownPatterns?.length ?? 0) + 1;
      final message = await c.uploadOwnPattern('My pattern $n', bytes);
      if (!mounted) return;
      // (TESTER17: the panel closed, so the picture, selected with its bar,
      // is not covered.)
      _closePanel();
      showToast(context, message);
    } on ApiException catch (e) {
      if (mounted) showToast(context, e.message);
    } on Object {
      if (mounted) showToast(context, 'This picture could not be read.');
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  Future<void> _addLogo() async {
    final bytes = await pickPhoto(context);
    if (bytes == null) return;
    c.logos.add(bytes);
    c.edit(() => c.logoImage = bytes);
    if (mounted) showToast(context, 'Logo placed on the chest.');
  }

  /// The picture attached in the Ask 3DEEZI bar put on the kit as the
  /// customer's own artwork (ARTUP, client 2026-11-18 "the upload artwork
  /// doesn't work": "put my logo on the front" with the logo attached came
  /// back as an AI-made print): on the front as an image layer (moved and
  /// resized like any artwork), or printed all over when asked. No AI.
  Future<void> _putPicture(Uint8List image, String how) async {
    setState(() => _askImage = null);
    _prompt.clear();
    try {
      final type = image.length > 3 && image[0] == 0x89 && image[1] == 0x50
          ? 'image/png'
          : image.length > 11 && image[8] == 0x57 && image[9] == 0x45
          ? 'image/webp'
          : 'image/jpeg';
      final raw = 'data:$type;base64,${base64Encode(image)}';
      final process = c.processArtwork;
      final src = process == null ? raw : await process(raw, maxSize: 1600);
      if (how == 'allover') {
        await c.placeArtwork(src, 'My artwork', allOver: true);
      } else if (isAccessory(c.garment)) {
        var aspect = 1.0;
        try {
          final shown = await decodeImageFromList(image);
          aspect = shown.width / math.max(1, shown.height);
        } on Object {
          aspect = 1;
        }
        final layer = accessoryFrontLayer(c.garment, src, 'My artwork', aspect);
        if (layer != null) {
          c.addLayer(layer);
        } else {
          c.edit(() => c.logoImage = image);
        }
      } else {
        await c.placeArtwork(src, 'My artwork');
      }
      if (mounted) {
        showToast(
          context,
          how == 'allover'
              ? 'Your picture is printed all over the kit. Undo takes it off.'
              : 'Your artwork is on the front of the kit. Drag and resize it in the 2D panels.',
        );
      }
    } on Object {
      if (mounted) showToast(context, 'Your picture could not go on the kit.');
    }
  }

  void _send() {
    final text = _prompt.text.trim();
    final picture = _askImage;
    final how = picture == null ? null : wantsPictureOnKit(text);
    if (picture != null && how != null) {
      FocusScope.of(context).unfocus();
      _putPicture(picture, how);
      return;
    }
    if (text.isEmpty) {
      showToast(context, 'Describe a change, e.g. "make the collar gold".');
      return;
    }
    _prompt.clear();
    FocusScope.of(context).unfocus();
    _ask(text);
  }

  /// See it on a player: fresh 3D front and back pictures as the reference,
  /// never older captures (player_shot.dart).
  Future<void> _onPlayer() => openPlayerShotFromStudio(
    context,
    c,
    live3d: _live3d,
    busy: (busy) {
      if (mounted) setState(() => _busy = busy);
    },
  );

  Future<void> _leave(AppScreen next) async {
    if (_live3d) {
      setState(() => _busy = 'Capturing your kit…');
      await c.captureViews(panels: next == AppScreen.saveProject);
      if (next == AppScreen.export) {
        c.studioTurnVideo = await c.recordTurnVideo?.call();
      }
      if (!mounted) return;
      setState(() => _busy = null);
    }
    c.go(next);
  }

  Future<void> _exportBoard() async {
    setState(() => _busy = 'Exporting artboard...');
    try {
      final image = await c.captureBoard?.call();
      if (!mounted) return;
      if (image == null) {
        showToast(context, 'The artboard is not ready. Please try again.');
        return;
      }
      final box = context.findRenderObject() as RenderBox?;
      final origin = box == null
          ? null
          : box.localToGlobal(Offset.zero) & box.size;
      final message = await shareImage(
        image,
        '3DEEZI-artboard.png',
        origin: origin,
      );
      if (mounted) showToast(context, message);
    } on Object catch (error) {
      if (mounted) showToast(context, '$error');
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  /// The 3D may be drawn larger than the stage: drags and drops are placed
  /// on the 3D's own box.
  RenderBox? get _dropBox =>
      (_viewerKey.currentContext ?? _stageKey.currentContext)
              ?.findRenderObject()
          as RenderBox?;

  // ---------- MOVE DESIGN (user 7 Dec): a design picture on the kit (AI
  // design, My design picture) is dragged on the garment, front or back.
  bool _movingPicture = false;
  Offset? _moveFrom;
  List<double> _moveBase = const [0, 0];
  String _moveSide = 'front';
  bool _moveStepped = false;
  List<double>? _moveNext;
  Timer? _moveTimer;

  void _moveSend() {
    _moveTimer = null;
    final next = _moveNext;
    if (next == null || !mounted) return;
    _moveNext = null;
    c.movePicture(_moveSide, next, step: !_moveStepped);
    _moveStepped = true;
  }

  Future<void> _openPictureMove() async {
    // The chosen side faces the customer and stays (no idle turning while
    // the design is dragged).
    await c.showView(c.view == 'Back' ? 'Back' : 'Front');
    if (mounted) setState(() => _movingPicture = true);
  }

  Widget _pictureMoveShield(BuildContext context) => OverViewer(
    child: GestureDetector(
      key: const ValueKey('picture-move-shield'),
      behavior: HitTestBehavior.opaque,
      onPanStart: (d) {
        _moveFrom = d.localPosition;
        _moveSide = c.pictureSide;
        _moveBase = c.pictureShift(_moveSide);
        _moveStepped = false;
      },
      onPanUpdate: (d) {
        final from = _moveFrom;
        if (from == null) return;
        final size = math.max(240.0, context.size?.height ?? 480.0);
        final by = d.localPosition - from;
        _moveNext = [
          _moveBase[0] + by.dx / (size * .5),
          _moveBase[1] + by.dy / (size * .62),
        ];
        _moveTimer ??= Timer(const Duration(milliseconds: 110), _moveSend);
      },
      onPanEnd: (_) {
        _moveTimer?.cancel();
        _moveSend();
        _moveFrom = null;
      },
      onPanCancel: () {
        _moveTimer?.cancel();
        _moveSend();
        _moveFrom = null;
      },
      child: DecoratedBox(
        decoration: BoxDecoration(
          border: Border.all(
            color: Palette.cyan.withValues(alpha: .4),
            width: 2,
          ),
          borderRadius: BorderRadius.circular(14),
        ),
        child: const SizedBox.expand(),
      ),
    ),
  );

  Widget _pictureMoveBar() {
    Widget pill(
      String label,
      VoidCallback onTap, {
      bool strong = false,
      IconData? icon,
      String? id,
    }) => InkWell(
      key: id == null ? null : ValueKey(id),
      borderRadius: BorderRadius.circular(18),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        decoration: BoxDecoration(
          color: strong ? Palette.cyan : Colors.transparent,
          borderRadius: BorderRadius.circular(18),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (icon != null) ...[
              Icon(icon, size: 15, color: strong ? Colors.black : Palette.text),
              const SizedBox(width: 5),
            ],
            Text(
              label,
              style: TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w700,
                color: strong ? Colors.black : Palette.text,
              ),
            ),
          ],
        ),
      ),
    );
    return OverViewer(
      child: Material(
        color: const Color(0xd908131e),
        shape: StadiumBorder(
          side: BorderSide(color: Palette.cyan.withValues(alpha: .35)),
        ),
        clipBehavior: Clip.antiAlias,
        child: Padding(
          padding: const EdgeInsets.all(3),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: _movingPicture
                ? [
                    Padding(
                      padding: const EdgeInsets.only(left: 10, right: 4),
                      child: Text(
                        'Drag the design on the ${c.pictureSide}',
                        style: const TextStyle(
                          fontSize: 12,
                          color: Palette.text,
                        ),
                      ),
                    ),
                    if (c.pictureMoved)
                      pill(
                        'Reset',
                        c.resetPictureShift,
                        icon: Icons.restart_alt,
                        id: 'picture-move-reset',
                      ),
                    pill(
                      'Done',
                      () => setState(() => _movingPicture = false),
                      strong: true,
                      id: 'picture-move-done',
                    ),
                  ]
                : [
                    pill(
                      'Move design',
                      _openPictureMove,
                      icon: Icons.open_with,
                      id: 'picture-move',
                    ),
                  ],
          ),
        ),
      ),
    );
  }

  // ---------- layout
  @override
  Widget build(BuildContext context) {
    // (No panel over the 3D's foot: nothing to keep clear of.)
    if (_overlayH != 0 && (_preview || (_panel == null && !_asking))) {
      _overlayH = 0;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _clearance(_toolH);
      });
    }
    final stage = Stack(
      key: _stageKey,
      children: [
        Positioned.fill(
          child: _live3d
              // Drawn a little larger than the box on a tall phone view, so
              // the kit fills more of it (as on the website); the 2D panels
              // and the viewer's own screens get exactly the box.
              ? _Zoomed(
                  // (The viewer frames the kit to the view itself now, ?tight
                  // in kit_viewer_3d.dart, 606.png: drawn larger it would
                  // cut a full kit's top and foot.)
                  enabled: false,
                  builder: (hidden) => KitViewer3D(
                    key: _viewerKey,
                    controller: c,
                    height: double.infinity,
                    hidden: hidden,
                  ),
                )
              : c.renderFront != null && !c.show3d
              ? Padding(
                  padding: const EdgeInsets.all(12),
                  child: artImage(
                    bytes: c.currentRender ?? c.renderFront,
                    fit: BoxFit.contain,
                  ),
                )
              : KitPreview(controller: c, height: double.infinity),
        ),
        // PRESETS (client 25 Nov, 652.png): round preset thumbnails above
        // Front / Back / Side, to pick at any time; ✕ folds them away.
        if (_presetStripOn)
          Positioned(left: 0, right: 0, bottom: 58, child: PresetStrip(c)),
        // Front / Back / Side at the foot of the 3D, as on the website
        // (172.jpg): the sides stay clear for the kit.
        // (While a logo or words are selected on the kit, the buttons over
        // the 3D step aside for the viewer's own menu, 486.png.)
        if (!_preview && !c.boardMode && !c.viewerModal && !c.objectOnKit)
          Positioned(
            left: 0,
            right: 0,
            // (Above a panel open over the 3D's foot, 606.png.)
            bottom: 10 + _overlayH,
            child: Center(
              // Over the 3D's web frame: its own taps, not the kit's.
              child: OverViewer(
                child: _ViewBar(
                  view: c.view,
                  onView: (view) async {
                    final error = await c.showView(view);
                    if (error != null && context.mounted) {
                      showToast(context, error);
                    }
                  },
                ),
              ),
            ),
          ),
        if (!_preview &&
            !c.boardMode &&
            !c.viewerModal &&
            !c.objectOnKit &&
            c.renderFront != null &&
            KitViewer3D.supported)
          Positioned(
            right: 10,
            top: 10,
            child: OverViewer(
              child: _ModeSwitch(
                show3d: c.show3d,
                onChanged: (v) => c.update(() {
                  c.show3d = v;
                  if (!v && c.view == 'Side') c.view = 'Front';
                }),
              ),
            ),
          ),
        // Move design (user 7 Dec): a design picture on the kit is dragged
        // to another place on the garment.
        if (_live3d &&
            c.pictureOnKit &&
            !_preview &&
            !c.boardMode &&
            !c.viewerModal &&
            !c.objectOnKit) ...[
          if (_movingPicture)
            Positioned.fill(child: _pictureMoveShield(context)),
          Positioned(
            left: 0,
            right: 0,
            top: 44,
            child: Center(child: _pictureMoveBar()),
          ),
        ],
        // More (client 2026-11-18, 606.png: the row of chips over the 3D
        // folded away, so the kit is as big as the screen allows): Artboard,
        // See it on a player, 2D panels, Drag to kit, Artwork, Presets.
        if (!_preview && !c.boardMode && !c.viewerModal && !c.objectOnKit)
          Positioned(
            left: 8,
            top: 8,
            child: OverViewer(
              child: Material(
                color: const Color(0xcc08131e),
                shape: StadiumBorder(
                  side: BorderSide(color: Palette.cyan.withValues(alpha: .35)),
                ),
                clipBehavior: Clip.antiAlias,
                child: InkWell(
                  key: const ValueKey('studio-more'),
                  onTap: _openMore,
                  child: const Padding(
                    padding: EdgeInsets.fromLTRB(9, 5, 11, 5),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.more_horiz_rounded, size: 17),
                        SizedBox(width: 4),
                        Text(
                          'More',
                          style: TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        // The sport's garment tile the kit was chosen as ("Netball dress",
        // task 9.99), as on the website's stage.
        if (!_preview &&
            !c.boardMode &&
            !c.viewerModal &&
            !c.objectOnKit &&
            c.productName.isNotEmpty)
          Positioned(
            top: 12,
            // (Clear of More at the top-left on a 360 px phone: QATEST
            // 2026-11-19.)
            left: 84,
            right: 84,
            child: IgnorePointer(
              child: Center(
                child: Container(
                  key: const ValueKey('studio-product'),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: const Color(0xcc08131e),
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: const Color(0x3300d9ed)),
                  ),
                  child: Text(
                    '${c.sport} · ${c.productName}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 11.5),
                  ),
                ),
              ),
            ),
          ),
        if (_busy != null || c.renderingBack || c.printBusy)
          Positioned(
            // Above the Front / Back / Side bar.
            bottom: !_preview && !c.boardMode && !c.viewerModal
                ? 56 +
                      _overlayH +
                      (_presetStripOn ? (c.presetStripHidden ? 34 : 112) : 0)
                : 12,
            left: 0,
            right: 0,
            child: Center(
              child: BusyBadge(
                _busy ??
                    (c.printBusy
                        ? 'Creating AI print…'
                        : 'Rendering back view…'),
              ),
            ),
          ),
        // A design picture on its way onto the 3D kit (client 8 Dec): a
        // loading sign over the 3D view until its check screen opens, and
        // again until the kit is painted with it.
        if (c.placingPicture && !c.viewerModal)
          Positioned.fill(
            child: OverViewer(
              child: ColoredBox(
                color: const Color(0xFF06121D),
                child: Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const SizedBox(
                          width: 38,
                          height: 38,
                          child: CircularProgressIndicator(
                            strokeWidth: 3,
                            color: Palette.cyan,
                          ),
                        ),
                        const SizedBox(height: 16),
                        Semantics(
                          liveRegion: true,
                          child: const Text(
                            'Putting your design on the 3D model…',
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              color: Palette.text,
                              fontSize: 17,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                        const SizedBox(height: 8),
                        const Text(
                          'Your garment and your picture are loading. '
                          'This takes a moment.',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: Palette.text, fontSize: 13),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
      ],
    );

    final panel = _preview ? null : _panel;
    // A tap on one part of the 3D kit opens its Part panel (task 9.134):
    // while the kit shows in 3D, not in Preview, and not while the Colours
    // panel picks colours with its taps.
    final pickParts =
        c.show3d &&
        !_preview &&
        !c.boardMode &&
        !c.viewerModal &&
        panel != 'Colours';
    if (pickParts != (c.partPick == _onPartPick)) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && pickParts != (c.partPick == _onPartPick)) {
          c.setPartPick(pickParts ? _onPartPick : null);
        }
      });
    }
    return LayoutBuilder(
      builder: (context, box) => Column(
        children: [
          _StudioBar(
            c: c,
            preview: _preview,
            onBack: c.back,
            onPreview: () {
              // Preview shows the kit alone: the panel closes.
              if (!_preview) _closePanel();
              setState(() => _preview = !_preview);
              if (_preview) c.studioClearance.value = 0;
            },
            onSave: () => _leave(AppScreen.saveProject),
            onShowcase: () => _leave(AppScreen.showcase),
            onMockup: () {
              // Like the website: signed out, it asks you to sign in first.
              if (!c.signedIn) {
                showToast(context, 'Sign in to make studio mockups.');
                c.go(AppScreen.auth);
                return;
              }
              _leave(AppScreen.mockup);
            },
          ),
          // The 2D panels' own buttons (zoom, fit, reset, export) in a slim
          // row while they show; everything else of the old chip row is in
          // More (606.png).
          if (!_preview && panel == null && c.boardMode)
            SizedBox(
              height: 44,
              child: ChipRow(
                children: [
                  ActionChipPill(
                    'Back to 3D',
                    selected: true,
                    onTap: () => c.update(() => c.boardMode = false),
                  ),
                  // Pinch or drag on the panels works too; these are the
                  // same zoom steps as the website's buttons.
                  ActionChipPill(
                    'Zoom −',
                    onTap: () => c.zoomBoard?.call('out'),
                  ),
                  ActionChipPill(
                    'Zoom +',
                    onTap: () => c.zoomBoard?.call('in'),
                  ),
                  ActionChipPill('Fit', onTap: () => c.zoomBoard?.call('fit')),
                  if (c.marks.isNotEmpty)
                    // The wordmark, crest, sponsor, name and number back in
                    // their places (and shown again if removed).
                    ActionChipPill(
                      'Reset layout',
                      onTap: () => c.edit(() => c.marks = {}),
                    ),
                  ActionChipPill(
                    'Export board',
                    onTap: _busy == null ? _exportBoard : null,
                  ),
                ],
              ),
            ),
          if (_tray && !_preview && panel == null) DragTray(c),
          Expanded(
            child: Stack(
              children: [
                Positioned.fill(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 4),
                    child: DragTarget<KitDrop>(
                      // The part under the finger glows on the 3D while
                      // dragging.
                      onMove: (details) {
                        final box = _dropBox;
                        if (box != null) DragTray.hover(c, details.offset, box);
                      },
                      onLeave: (_) => c.hoverGarment?.call(null),
                      onAcceptWithDetails: (details) async {
                        final box = _dropBox;
                        if (box == null) return;
                        final note = await DragTray.drop(
                          c,
                          details.data,
                          details.offset,
                          box,
                        );
                        if (note != null && mounted) showToast(context, note);
                      },
                      builder: (context, candidates, _) => DecoratedBox(
                        position: DecorationPosition.foreground,
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(18),
                          border: candidates.isEmpty
                              ? null
                              : Border.all(color: Palette.cyan, width: 2.5),
                        ),
                        child: ClipRRect(
                          borderRadius: BorderRadius.circular(18),
                          child: stage,
                        ),
                      ),
                    ),
                  ),
                ),
                // A tool (or Ask 3DEEZI) opens as a compact panel over the 3D's
                // foot (606.png): the kit keeps its size above it and every
                // change shows on it live.
                if (panel != null || (_asking && !_preview))
                  Positioned(
                    left: 0,
                    right: 0,
                    bottom: 0,
                    child: OverViewer(
                      child: _HeightReport(
                        onHeight: _onOverlay,
                        child: panel != null
                            ? _ToolPanel(
                                key: ValueKey('studio-panel-$panel'),
                                // The Part panel is named by its part ("Left
                                // sleeve").
                                title: panel == 'Part'
                                    ? partLabel(_partKey ?? '')
                                    : panel,
                                maxHeight: math.max(
                                  220,
                                  box.maxHeight *
                                      (panel == 'Colours' || panel == 'Part'
                                          ? .5
                                          : panel == 'Patterns'
                                          ? .54
                                          : .42),
                                ),
                                // Patterns (client 607): see-through glass;
                                // one line while a thumbnail is dragged.
                                glass: panel == 'Patterns',
                                compact: panel == 'Patterns' && _patternDrag,
                                onClose: _closePanel,
                                action: panel == 'Patterns'
                                    ? Row(
                                        children: [
                                          const Expanded(
                                            child: Text(
                                              'Tap, or hold and drag',
                                              maxLines: 1,
                                              overflow: TextOverflow.ellipsis,
                                              style: TextStyle(
                                                fontSize: 10.5,
                                                color: Color(0xff9cc3d0),
                                              ),
                                            ),
                                          ),
                                          _PanelAction(
                                            key: const ValueKey('pattern-more'),
                                            icon: _more
                                                ? Icons.expand_less_rounded
                                                : Icons.tune,
                                            label: _more ? 'Less' : 'More',
                                            onTap: () =>
                                                setState(() => _more = !_more),
                                          ),
                                        ],
                                      )
                                    : panel == 'Colours'
                                    ? _PanelAction(
                                        key: const ValueKey('colour-more'),
                                        icon: _more
                                            ? Icons.expand_less_rounded
                                            : Icons.tune,
                                        label: _more
                                            ? 'Less'
                                            : 'Gradient & fabric',
                                        onTap: () =>
                                            setState(() => _more = !_more),
                                      )
                                    : panel == 'Part' && _partKey != null
                                    ? PartResetAction(c, _partKey!)
                                    : null,
                                child: _panelBody(panel),
                              )
                            : _ToolPanel(
                                key: const ValueKey('studio-ask'),
                                title: 'Ask 3DEEZI',
                                maxHeight: math.max(160, box.maxHeight * .4),
                                onClose: () => setState(() => _asking = false),
                                child: _askBody(),
                              ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          // One tool row (606.png): the tools, then Ask 3DEEZI.
          if (!_preview)
            _HeightReport(
              onHeight: _onTools,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(0, 6, 10, 8),
                child: Row(
                  children: [
                    Expanded(
                      child: _ToolTabs(
                        selected: panel,
                        onTap: (tool) {
                          setState(() => _asking = false);
                          _openTool(tool);
                        },
                      ),
                    ),
                    Container(
                      width: 1,
                      height: 34,
                      color: Palette.border,
                      margin: const EdgeInsets.only(right: 8),
                    ),
                    OutlinedButton(
                      key: const ValueKey('studio-ask-open'),
                      onPressed: () {
                        _closePanel();
                        setState(() => _asking = !_asking);
                      },
                      style: OutlinedButton.styleFrom(
                        foregroundColor: Palette.cyan,
                        backgroundColor: _asking
                            ? Palette.cyan.withValues(alpha: .14)
                            : null,
                        side: const BorderSide(color: Palette.cyan, width: 1.5),
                        padding: const EdgeInsets.symmetric(horizontal: 10),
                        minimumSize: const Size(0, 40),
                        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                        textStyle: const TextStyle(
                          fontFamily: 'Rajdhani',
                          fontWeight: FontWeight.w700,
                          fontSize: 14,
                        ),
                      ),
                      // (Its own name for screen readers and tests: the round
                      // 3DEEZI ASSIST button's starts with the same words.)
                      child: Semantics(
                        label: 'Ask 3DEEZI to change the design',
                        excludeSemantics: true,
                        child: const Text('Ask 3DEEZI'),
                      ),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }

  /// Ask 3DEEZI (606.png): the AI prompt bar and the quick asks, in a panel
  /// over the 3D's foot.
  Widget _askBody() => Column(
    mainAxisSize: MainAxisSize.min,
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(12, 6, 12, 4),
        child: Container(
          padding: const EdgeInsets.fromLTRB(2, 0, 4, 0),
          decoration: BoxDecoration(
            color: Palette.surface,
            borderRadius: BorderRadius.circular(28),
            border: Border.all(
              color: Palette.cyan.withValues(alpha: .75),
              width: 2,
            ),
            boxShadow: [
              BoxShadow(
                color: Palette.cyan.withValues(alpha: .28),
                blurRadius: 16,
              ),
            ],
          ),
          child: Row(
            children: [
              IconButton(
                tooltip:
                    'Attach a picture: put it on the kit, or send it to the AI as a reference',
                visualDensity: VisualDensity.compact,
                onPressed: _busy != null
                    ? null
                    : () async {
                        final image = await pickPhoto(context);
                        if (image != null && mounted)
                          setState(() => _askImage = image);
                      },
                icon: _askImage == null
                    ? const Icon(
                        Icons.add_photo_alternate_outlined,
                        size: 20,
                        color: Palette.cyan,
                      )
                    : ClipRRect(
                        borderRadius: BorderRadius.circular(6),
                        child: Image.memory(
                          _askImage!,
                          width: 26,
                          height: 26,
                          fit: BoxFit.cover,
                        ),
                      ),
              ),
              if (_askImage != null)
                TextButton(
                  onPressed: _busy != null
                      ? null
                      : () => _putPicture(
                          _askImage!,
                          wantsPictureOnKit(_prompt.text) ?? 'front',
                        ),
                  style: TextButton.styleFrom(
                    visualDensity: VisualDensity.compact,
                    padding: const EdgeInsets.symmetric(horizontal: 8),
                    foregroundColor: Palette.cyan,
                    textStyle: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  child: const Text('Put on kit'),
                ),
              Expanded(
                child: TextField(
                  controller: _prompt,
                  enabled: _busy == null,
                  textInputAction: TextInputAction.send,
                  onSubmitted: (_) => _send(),
                  style: const TextStyle(fontSize: 13),
                  decoration: const InputDecoration(
                    hintText: 'Ask 3DEEZI to change anything…',
                    border: InputBorder.none,
                    enabledBorder: InputBorder.none,
                    focusedBorder: InputBorder.none,
                    disabledBorder: InputBorder.none,
                    filled: false,
                    contentPadding: EdgeInsets.symmetric(vertical: 11),
                  ),
                ),
              ),
              IconButton.filled(
                tooltip: 'Send',
                visualDensity: VisualDensity.compact,
                onPressed: _busy == null ? _send : null,
                style: IconButton.styleFrom(
                  backgroundColor: Palette.cyan,
                  foregroundColor: Colors.black,
                ),
                icon: const Icon(Icons.send_rounded, size: 18),
              ),
            ],
          ),
        ),
      ),
      SizedBox(
        height: 42,
        child: ChipRow(
          padding: const EdgeInsets.fromLTRB(12, 4, 12, 6),
          children: [
            for (final (label, action) in [
              ('Make it black', () => _ask('Make the main colour black')),
              ('Add pattern', _newPattern),
              (
                'Change collar',
                () => _ask('Change the collar to a contrasting colour'),
              ),
              ('Add logo', _addLogo),
            ])
              ActionChipPill(label, onTap: _busy == null ? action : null),
          ],
        ),
      ),
    ],
  );

  /// The panel over the 3D's foot changed height (or closed).
  void _onOverlay(double height) {
    if (!mounted || (_overlayH - height).abs() < .5) return;
    setState(() => _overlayH = height);
    _clearance(_toolH + _overlayH);
  }

  void _onTools(double height) {
    if (!mounted) return;
    _toolH = height;
    _clearance(_toolH + _overlayH);
  }

  /// More (606.png): what the chip row over the 3D had.
  Future<void> _openMore() => showModalBottomSheet<void>(
    context: context,
    backgroundColor: Palette.surface,
    useSafeArea: true,
    builder: (sheet) {
      Widget item(
        String label,
        IconData icon,
        VoidCallback? onTap, {
        Key? key,
        bool on = false,
      }) => ListTile(
        key: key,
        leading: Icon(icon, color: on ? Palette.cyan : Palette.text),
        title: Text(label),
        trailing: on
            ? const Icon(Icons.check_rounded, color: Palette.cyan)
            : null,
        enabled: onTap != null,
        onTap: onTap == null
            ? null
            : () {
                Navigator.of(sheet).pop();
                onTap();
              },
      );
      return SafeArea(
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const SheetTop(),
              item(
                'Artboard',
                Icons.brush_outlined,
                () => c.go(AppScreen.artboard),
              ),
              item(
                'See it on a player',
                Icons.person_outline,
                _busy == null ? _onPlayer : null,
              ),
              item(
                '2D panels',
                Icons.view_quilt_outlined,
                KitViewer3D.supported
                    ? () => c.update(() {
                        c.show3d = true;
                        c.boardMode = true;
                      })
                    : null,
              ),
              // The client's professional jersey model, a preview until
              // approved (off by default, remembered on this device).
              if (c.garment == 'Jersey' && KitViewer3D.supported)
                item(
                  'High quality jersey (preview)',
                  Icons.high_quality_outlined,
                  () {
                    c.setHqJersey(!c.hqJersey);
                    if (c.hqJersey) c.show3d = true;
                  },
                  key: const ValueKey('studio-hq-jersey'),
                  on: c.hqJersey,
                ),
              item(
                'Drag to kit',
                Icons.pan_tool_alt_outlined,
                () => setState(() => _tray = !_tray),
                on: _tray,
              ),
              item('Artwork', Icons.image_outlined, () => _openTool('Artwork')),
              item('Presets', Icons.style_outlined, () {
                // (Brings the PRESETS strip back too, 652.png.)
                if (c.presetStripHidden) {
                  c.update(() => c.presetStripHidden = false);
                }
                _openTool('Presets');
              }),
            ],
          ),
        ),
      );
    },
  );

  /// The height of the controls under the 3D, for the round Assist button.
  void _clearance(double height) {
    if (!mounted || (c.studioClearance.value - height).abs() < .5) return;
    c.studioClearance.value = height;
  }

  /// The tool tabs open their panel under the 3D; Artwork and Preset designs
  /// are tall tools and keep their sheet.
  static const _panels = {
    'Colours',
    'Patterns',
    'Logos',
    'Text',
    'Garment',
    'Style',
    'Part',
  };

  void _openTool(String tool) {
    if (_panels.contains(tool)) {
      setState(() {
        _panel = tool;
        _more = false;
        _preview = false;
      });
      c.closeStudioPanel = _closePanel;
      return;
    }
    _closePanel();
    _openSheet(tool);
  }

  /// The PRESETS strip (652.png) shows over the 3D while no panel is open.
  bool get _presetStripOn =>
      !_preview &&
      !c.boardMode &&
      !c.viewerModal &&
      !c.objectOnKit &&
      _panel == null &&
      !_asking;

  void _closePanel() {
    if (c.closeStudioPanel == _closePanel) c.closeStudioPanel = null;
    if (_panel == null || !mounted) return;
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() {
      _panel = null;
      _more = false;
      _colourPick = null;
    });
  }

  /// The viewer's 'partPick': a tap on one part of the kit (the viewer lights
  /// it up) opens its Part panel, or moves the open one to it; a part
  /// without one (a hoodie's hood) says where its colours are.
  void _onPartPick(Map<String, dynamic> pick) {
    if (!mounted || pick['hit'] != true || _preview) return;
    final key = pick['partKey'];
    // Task 9.137, what you tap is what you change: a tap on the pattern
    // opens Colours on the pattern colour (no Part panel open), or the
    // part's own PATTERN tab (its Part panel open).
    final onPattern =
        pick['slot'] == 'pattern' || pick['slot'] == 'pattern-image';
    if (onPattern && (_panel != 'Part' || key is! String)) {
      setState(() => _colourPick = pick);
      _openTool('Colours');
      return;
    }
    if (onPattern) _partTab = (_partTab ?? 0) + 1;
    // The Waterproof Jacket's own areas (hood, hood lining, cuffs and hem
    // band; the viewer names them): their own colour in Colours.
    final area = pick['area'];
    if (c.zoneColors.containsKey('waterproofJacket') &&
        (area == 'hood' || area == 'lining' || area == 'rib')) {
      setState(() => _colourPick = {'hit': true, 'slot': 'main', 'area': area});
      _openTool('Colours');
      return;
    }
    if (key is! String || !partsOf(c.garment, c.zoneColors).contains(key)) {
      showToast(
        context,
        pick['zone'] == 'hood'
            ? 'The hood keeps its own colours: change them in Colours.'
            : 'This part keeps its own colours: change them in Colours.',
      );
      return;
    }
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() {
      _partKey = key;
      _partAt = {
        for (final field in const ['part', 'side', 'x', 'y'])
          if (pick[field] != null) field: pick[field],
      };
    });
    _openTool('Part');
  }

  Widget _panelBody(String tool) => switch (tool) {
    'Colours' => _ColoursTool(
      c,
      more: _more,
      onDone: _closePanel,
      firstPick: _colourPick,
      // A tapped part's own panel, lit up (as the website).
      onPart: (key) {
        setState(() {
          _partKey = key;
          _partAt = null;
        });
        _openTool('Part');
        c.glowPart?.call({'part': partPiece(key), 'key': key});
      },
    ),
    'Part' => PartPanel(
      c,
      partKey: _partKey ?? 'front',
      at: _partAt,
      patternTab: _partTab,
      swatches: _swatches,
      onPart: (key) => setState(() {
        _partKey = key;
        _partAt = null;
      }),
      onDone: _closePanel,
    ),
    'Patterns' => PatternsPanel(
      c,
      more: _more,
      onGenerate: _newPattern,
      onUpload: _uploadPattern,
      onDragging: (on) {
        if (mounted) setState(() => _patternDrag = on);
      },
    ),
    'Logos' => _LogosTool(c, onSponsor: _addSponsor, onUpload: _addLogo),
    'Text' => _TextTool(c),
    // Garment style (NK1): the neck, the neck trim, a rugby jersey's collar
    // and fit; More colours opens the collar's own Part panel.
    'Style' => GarmentStyleTool(
      c,
      onGarment: () => _openTool('Garment'),
      onMoreColours: () {
        setState(() {
          _partKey = 'collar';
          _partAt = null;
        });
        _openTool('Part');
        c.glowPart?.call({'part': 'top', 'key': 'collar'});
      },
      // (FIXER38 24 Dec) The sleeve trim's: its own Part panel.
      onMoreSleeveColours: () {
        setState(() {
          _partKey = 'cuffs';
          _partAt = null;
        });
        _openTool('Part');
      },
    ),
    _ => _GarmentTool(c),
  };

  // A tall tool (Preset designs, Artwork) fills the screen: useSafeArea keeps
  // it below the iPhone notch, and SheetTop gives it a ✕ and a drag handle
  // (iPhones have no Back button; Android Back closes it too).
  void _openSheet(String tool) => showModalBottomSheet<void>(
    context: context,
    backgroundColor: Palette.surface,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (sheet) => AnimatedBuilder(
      animation: c,
      builder: (context, _) => Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const SheetTop(),
          Flexible(
            child: Padding(
              padding: EdgeInsets.fromLTRB(
                20,
                0,
                20,
                20 + MediaQuery.viewInsetsOf(context).bottom,
              ),
              child: SingleChildScrollView(
                child: tool == 'Artwork'
                    ? StudioArtworkTool(c)
                    : StudioPresetsTool(c),
              ),
            ),
          ),
        ],
      ),
    ),
  );
}

/// Reports its child's height after layout (once per change).
class _HeightReport extends SingleChildRenderObjectWidget {
  const _HeightReport({required this.onHeight, super.child});
  final ValueChanged<double> onHeight;
  @override
  RenderObject createRenderObject(BuildContext context) =>
      _RenderHeightReport(onHeight);
  @override
  void updateRenderObject(BuildContext context, _RenderHeightReport render) =>
      render.onHeight = onHeight;
}

class _RenderHeightReport extends RenderProxyBox {
  _RenderHeightReport(this.onHeight);
  ValueChanged<double> onHeight;
  double? _sent;

  @override
  void performLayout() {
    super.performLayout();
    final height = size.height;
    if (height == _sent) return;
    _sent = height;
    SchedulerBinding.instance.addPostFrameCallback((_) => onHeight(height));
  }
}

/// The compact tool panel under the 3D (173.jpg): its name, an optional
/// action and a ✕ on top, the tool below (scrolling when it is taller than
/// [maxHeight]).
class _ToolPanel extends StatelessWidget {
  const _ToolPanel({
    super.key,
    required this.title,
    required this.maxHeight,
    required this.onClose,
    required this.child,
    this.action,
    this.glass = false,
    this.compact = false,
  });
  final String title;
  final double maxHeight;
  final VoidCallback onClose;
  final Widget child;
  final Widget? action;

  /// See-through dark glass with a thin cyan rim (Patterns, client 607): the
  /// scene shows through it.
  final bool glass;

  /// Only the body, without the header (a pattern being dragged).
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final box = Container(
      constraints: BoxConstraints(maxHeight: maxHeight),
      decoration: BoxDecoration(
        color: glass ? const Color(0x8c06121e) : Palette.surface,
        borderRadius: BorderRadius.circular(18),
        border: glass
            ? Border.all(color: Palette.cyan.withValues(alpha: .8))
            : Border.all(color: Palette.cyan.withValues(alpha: .3)),
        boxShadow: glass
            ? [
                BoxShadow(
                  color: Palette.cyan.withValues(alpha: .2),
                  blurRadius: 16,
                ),
              ]
            : const [
                BoxShadow(
                  color: Colors.black54,
                  blurRadius: 16,
                  offset: Offset(0, -3),
                ),
              ],
      ),
      child: _content(),
    );
    return Padding(
      padding: const EdgeInsets.fromLTRB(8, 6, 8, 6),
      child: glass
          ? ClipRRect(
              borderRadius: BorderRadius.circular(18),
              child: BackdropFilter(
                filter: ui.ImageFilter.blur(sigmaX: 7, sigmaY: 7),
                child: box,
              ),
            )
          : box,
    );
  }

  Widget _content() => Column(
    mainAxisSize: MainAxisSize.min,
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      if (!compact)
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 2, 4, 0),
          child: Row(
            children: [
              Text(
                title.toUpperCase(),
                maxLines: 1,
                style: const TextStyle(
                  fontFamily: 'Rajdhani',
                  fontWeight: FontWeight.w700,
                  fontSize: 17,
                  letterSpacing: .6,
                  color: Palette.text,
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Align(alignment: Alignment.centerRight, child: action),
              ),
              IconButton(
                key: const ValueKey('sheet-close'),
                tooltip: 'Close',
                style: IconButton.styleFrom(
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  minimumSize: const Size(38, 34),
                  padding: EdgeInsets.zero,
                ),
                onPressed: onClose,
                icon: const Icon(Icons.close, color: Palette.text, size: 20),
              ),
            ],
          ),
        ),
      Flexible(
        child: SingleChildScrollView(
          padding: compact
              ? const EdgeInsets.fromLTRB(12, 2, 12, 2)
              : const EdgeInsets.fromLTRB(12, 2, 12, 10),
          child: child,
        ),
      ),
    ],
  );
}

/// A small text action in a tool panel's header ("Gradient & fabric").
class _PanelAction extends StatelessWidget {
  const _PanelAction({
    super.key,
    required this.icon,
    required this.label,
    required this.onTap,
  });
  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    child: InkWell(
      borderRadius: BorderRadius.circular(10),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 9),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 16, color: Palette.cyan),
            const SizedBox(width: 5),
            Flexible(
              child: Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  color: Palette.cyan,
                  fontSize: 11.5,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          ],
        ),
      ),
    ),
  );
}

class _StudioBar extends StatelessWidget {
  const _StudioBar({
    required this.c,
    required this.preview,
    required this.onBack,
    required this.onPreview,
    required this.onSave,
    required this.onShowcase,
    required this.onMockup,
  });
  final AppController c;
  final bool preview;
  final VoidCallback onBack, onPreview, onSave, onShowcase, onMockup;

  // A fixed width per action, its label scaled down to fit: six actions and
  // Back (48 + 6 x 48 + padding) always fit a 360 px phone, even with larger iPhone text sizes (the
  // bar overflowed by 48 px at 375 and 390). On a narrower phone (320 px) the
  // six actions share the room left beside Back, so Save stays in full.
  Widget _action(
    String label,
    IconData icon,
    VoidCallback? onTap, [
    double width = 48,
  ]) => InkWell(
    borderRadius: BorderRadius.circular(10),
    onTap: onTap,
    child: SizedBox(
      width: width,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 2, vertical: 4),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              icon,
              size: 20,
              color: onTap == null ? Palette.border : Palette.text,
            ),
            FittedBox(
              fit: BoxFit.scaleDown,
              child: Text(
                label,
                maxLines: 1,
                style: TextStyle(
                  fontSize: 9.5,
                  color: onTap == null ? Palette.border : Palette.muted,
                ),
              ),
            ),
          ],
        ),
      ),
    ),
  );

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(4, 6, 8, 8),
    child: LayoutBuilder(
      builder: (context, box) {
        final w = ((box.maxWidth - 48) / 6).clamp(24.0, 48.0).toDouble();
        return Row(
          children: [
            IconButton(
              tooltip: 'Back',
              onPressed: onBack,
              icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 19),
            ),
            const Spacer(),
            _action('Undo', Icons.undo_rounded, c.canUndo ? c.undo : null, w),
            _action('Redo', Icons.redo_rounded, c.canRedo ? c.redo : null, w),
            const Spacer(),
            _action(
              preview ? 'Done' : 'Preview',
              preview ? Icons.fullscreen_exit : Icons.fullscreen,
              onPreview,
              w,
            ),
            _action('Showcase', Icons.auto_awesome, onShowcase, w),
            _action('Mockup', Icons.photo_camera_outlined, onMockup, w),
            _action('Save', Icons.bookmark_add_outlined, onSave, w),
          ],
        );
      },
    ),
  );
}

/// Front / Back / Side as one bar at the foot of the 3D (the website's look,
/// 172.jpg).
class _ViewBar extends StatelessWidget {
  const _ViewBar({required this.view, required this.onView});
  final String view;
  final ValueChanged<String> onView;

  @override
  Widget build(BuildContext context) => Container(
    key: const ValueKey('studio-views'),
    padding: const EdgeInsets.all(3),
    decoration: BoxDecoration(
      color: const Color(0xd908131e),
      borderRadius: BorderRadius.circular(22),
      border: Border.all(color: Palette.cyan.withValues(alpha: .35)),
    ),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (final v in const ['Front', 'Back', 'Side'])
          Semantics(
            button: true,
            selected: view == v,
            child: InkWell(
              borderRadius: BorderRadius.circular(18),
              onTap: () => onView(v),
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 180),
                constraints: const BoxConstraints(minWidth: 62),
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 7,
                ),
                decoration: BoxDecoration(
                  color: view == v ? Palette.cyan : Colors.transparent,
                  borderRadius: BorderRadius.circular(18),
                ),
                child: Text(
                  v,
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w700,
                    color: view == v ? Colors.black : Palette.text,
                  ),
                ),
              ),
            ),
          ),
      ],
    ),
  );
}

/// The live 3D a little larger than its box, centred (the stage clips it), on
/// a tall phone view: the kit fills about 85% of the view's width instead of
/// about 75%, as on the website. A wide view (a tablet, or a short view while
/// a tool panel is open) keeps the box; so do the 2D panels and the viewer's
/// own screens ([enabled] false).
class _Zoomed extends StatelessWidget {
  const _Zoomed({required this.enabled, required this.builder});
  final bool enabled;

  /// The 3D, told which edges fall outside the box (its menu stays clear).
  final Widget Function(EdgeInsets hidden) builder;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      final tall = box.maxHeight / math.max(1, box.maxWidth);
      final zoom = enabled ? (1 + (tall - 1) * .4).clamp(1.0, 1.14) : 1.0;
      final w = box.maxWidth * zoom, h = box.maxHeight * zoom;
      final dx = (w - box.maxWidth) / 2, dy = (h - box.maxHeight) / 2;
      return OverflowBox(
        minWidth: w,
        maxWidth: w,
        minHeight: h,
        maxHeight: h,
        child: builder(EdgeInsets.symmetric(horizontal: dx, vertical: dy)),
      );
    },
  );
}

class _ModeSwitch extends StatelessWidget {
  const _ModeSwitch({required this.show3d, required this.onChanged});
  final bool show3d;
  final ValueChanged<bool> onChanged;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(3),
    decoration: BoxDecoration(
      color: Palette.bg.withValues(alpha: .8),
      borderRadius: BorderRadius.circular(20),
      border: Border.all(color: Palette.border),
    ),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (final (label, value) in const [('3D', true), ('AI render', false)])
          GestureDetector(
            onTap: () => onChanged(value),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 200),
              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
              decoration: BoxDecoration(
                color: show3d == value ? Palette.cyan : Colors.transparent,
                borderRadius: BorderRadius.circular(16),
              ),
              child: Text(
                label,
                style: TextStyle(
                  fontSize: 10.5,
                  fontWeight: FontWeight.w700,
                  color: show3d == value ? Colors.black : Palette.muted,
                ),
              ),
            ),
          ),
      ],
    ),
  );
}

class _ToolTabs extends StatelessWidget {
  const _ToolTabs({required this.onTap, this.selected});
  final ValueChanged<String> onTap;

  /// The tool whose panel is open (lit, 605.png).
  final String? selected;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 12),
    child: Row(
      children: [
        for (final (label, icon) in const [
          ('Colours', Icons.palette_outlined),
          ('Patterns', Icons.grid_view_rounded),
          ('Logos', Icons.shield_outlined),
          ('Text', Icons.text_fields_rounded),
          ('Garment', Icons.checkroom_outlined),
          ('Style', Icons.dry_cleaning_outlined),
        ])
          Expanded(
            child: InkWell(
              borderRadius: BorderRadius.circular(12),
              onTap: () => onTap(label),
              child: Padding(
                // (A little room between the labels: "Colours" and
                // "Patterns" touched on a 360 px phone, QATEST 2026-11-19.)
                padding: const EdgeInsets.symmetric(vertical: 4, horizontal: 2),
                child: Column(
                  children: [
                    Icon(icon, size: 21, color: Palette.cyan),
                    const SizedBox(height: 3),
                    // (Scaled down to fit beside Ask 3DEEZI on a 360 px phone.)
                    FittedBox(
                      fit: BoxFit.scaleDown,
                      child: Text(
                        label,
                        maxLines: 1,
                        style: TextStyle(
                          fontSize: 10.5,
                          fontWeight: FontWeight.w600,
                          color: selected == label ? Palette.cyan : null,
                        ),
                      ),
                    ),
                    // The open tool's underline (606.png).
                    Container(
                      margin: const EdgeInsets.only(top: 3),
                      width: 22,
                      height: 2,
                      color: selected == label
                          ? Palette.cyan
                          : Colors.transparent,
                    ),
                  ],
                ),
              ),
            ),
          ),
      ],
    ),
  );
}

// ---------- tool panels
/// Colours (173.jpg): Primary / Secondary / Accent tabs, the compact wheel
/// with its swatch, HEX and brightness, recent and quick colours and Done.
/// [more] adds Fabric type and Gradient fill under them.
class _ColoursTool extends StatefulWidget {
  const _ColoursTool(
    this.c, {
    required this.more,
    required this.onDone,
    this.onPart,
    this.firstPick,
  });
  final AppController c;
  final bool more;
  final VoidCallback onDone;

  /// The kit tap that opened the panel (a tap on the pattern, task 9.137).
  final Map<String, dynamic>? firstPick;

  /// Opens a tapped part's own panel (its "Edit … on its own" link).
  final ValueChanged<String>? onPart;
  @override
  State<_ColoursTool> createState() => _ColoursToolState();
}

class _ColoursToolState extends State<_ColoursTool> {
  int _slot = 0;

  /// A hoodie, varsity or track jacket area chosen by tapping the kit: the
  /// wheel then sets that area's own colour (zoneColors); a tab clears it.
  String? _area;
  bool _dragging = false;

  /// The one-time "tap the kit" tip (remembered on the device).
  static const hintKey = '3deezi.colourPickHint';
  bool _hint = false;

  /// A tap on an uploaded picture pattern (Full colour): it keeps its own
  /// colours, so the tip says how to recolour it.
  bool _pictureTip = false;

  /// The part the last tap was on (task 9.134): a link edits it on its own,
  /// as the website's Colours panel.
  String? _part;

  /// The parts with a pattern colour of their own (they keep it).
  List<String> get _ownPatternParts => [
    for (final key in partsOf(c.garment, c.zoneColors))
      if (c.parts[key] case {'patternColour': String _}) key,
  ];
  AppController get c => widget.c;

  @override
  void initState() {
    super.initState();
    c.colourPick = _onPick;
    if (widget.firstPick case final pick?) {
      final slot = pick['slot'];
      _slot = slot == 'pattern' || slot == 'pattern-image' ? 3 : _slot;
      _pictureTip = slot == 'pattern-image';
      // (A tap's own area, the Waterproof Jacket's: named at once.)
      if (pick['area'] case final String area when _areas.containsKey(area)) {
        _area = area;
      }
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && c.colourPick == _onPick) c.setColourPick(_onPick);
    });
    _loadHint();
  }

  Future<void> _loadHint() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      if (prefs.getBool(hintKey) == true) return;
      await prefs.setBool(hintKey, true);
      if (mounted) setState(() => _hint = true);
    } catch (_) {}
  }

  @override
  void dispose() {
    if (c.colourPick == _onPick) {
      c.colourPick = null;
      // After this frame: the panel closes while the Studio rebuilds.
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (c.colourPick == null) c.setColourPick(null);
      });
    }
    super.dispose();
  }

  // (FIXER34 24 Dec, item (c): a track jacket's areas as its rows list them;
  // the Waterproof Jacket's own: body, hood, hood lining, cuffs and hem band.)
  Map<String, String> get _areas => isTrack(c.garment)
      ? trackAreasOf(c.zoneColors, c.trackStyle)
      : isVarsity(c.garment)
      ? varsityAreas
      : isBballShorts(c.garment, c.zoneColors)
      ? bballAreas
      : isNetballDress(c.garment)
      ? dressAreas
      : isHoodie(c.garment)
      ? {
          for (final e in hoodieAreas.entries)
            if (e.key != 'zip' || c.garment == 'Zip hoodie') e.key: e.value,
        }
      : const {};

  /// The viewer's tapped part: its kit colour tab, or the area's own colour.
  void _onPick(Map<String, dynamic> pick) {
    if (!mounted) return;
    final slot = const [
      'main',
      'secondary',
      'accent',
      'pattern',
    ].indexOf('${pick['slot']}');
    final picture = pick['slot'] == 'pattern-image';
    final area = pick['area'], part = pick['partKey'];
    setState(() {
      if (slot >= 0) _slot = slot;
      if (picture) _slot = 3;
      _pictureTip = picture;
      _area = area is String && _areas.containsKey(area) ? area : null;
      _part =
          !picture &&
              pick['slot'] != 'pattern' &&
              part is String &&
              partsOf(c.garment, c.zoneColors).contains(part)
          ? part
          : null;
      _dragging = false;
      _hint = false;
    });
  }

  Color get _slotColor =>
      [c.mainColor, c.secondaryColor, c.accentColor, _patternInk][_slot];

  /// The pattern's colour as the 3D shows it: its own once picked; before
  /// that, as the viewer paints it (an uploaded or AI pattern in the colour
  /// sent, a built-in pattern in a mix of the Primary and Secondary, area
  /// patterns in the Secondary).
  Color get _patternInk {
    final sent = c.patternColor == null
        ? c.defaultPatternColor
        : ProjectSync.color(c.patternColor);
    if (c.patternColorOwn == true || c.patternTile != null) return sent;
    if (c.pattern != 'Solid' && c.pattern != 'None') {
      return Color.lerp(c.mainColor, c.secondaryColor, .35) ?? sent;
    }
    return c.zones.values.any((z) => z != 'None') ? c.secondaryColor : sent;
  }

  Color get _current => _area != null && c.zoneColors[_area] != null
      ? ProjectSync.color(c.zoneColors[_area])
      : _slotColor;
  void _set(Color v) {
    if (_area case final area?) {
      c.zoneColors = {...c.zoneColors, area: ProjectSync.hex(v)};
      return;
    }
    switch (_slot) {
      case 0:
        c.mainColor = v;
      case 1:
        c.secondaryColor = v;
      case 2:
        c.accentColor = v;
      default:
        // By hand or after a tap on the pattern: every pattern in it.
        c.patternColor = ProjectSync.hex(v);
        c.patternColorOwn = true;
    }
  }

  /// The first change of a drag is one undo step; the rest follow live.
  void _change(Color v) {
    if (_dragging) {
      c.update(() => _set(v));
    } else {
      _dragging = true;
      c.edit(() => _set(v));
    }
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      if (_part case final part? when widget.onPart != null)
        Padding(
          padding: const EdgeInsets.only(top: 6),
          child: Row(
            children: [
              // Task 9.137: the tab's colour covers every part in it (both
              // sleeves, the body); this button changes the tapped one only.
              Expanded(
                child: Text(
                  'This colour is on every part shown in it.',
                  style: const TextStyle(fontSize: 11.5, color: Palette.muted),
                ),
              ),
              OutlinedButton.icon(
                key: const ValueKey('colour-part-link'),
                onPressed: () => widget.onPart!(part),
                iconAlignment: IconAlignment.end,
                icon: const Icon(Icons.chevron_right, size: 16),
                label: Text('Only the ${partLabel(part).toLowerCase()}'),
                style: OutlinedButton.styleFrom(
                  foregroundColor: Palette.cyan,
                  side: const BorderSide(color: Palette.cyan),
                  textStyle: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                  ),
                  visualDensity: VisualDensity.compact,
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                ),
              ),
            ],
          ),
        ),
      // Parts with their own colour (Parts) don't follow the kit's colours.
      for (final key in partsOf(c.garment, c.zoneColors))
        if (c.partStyleOf(key).colour != null)
          Row(
            key: ValueKey('colour-own-$key'),
            children: [
              Expanded(
                child: Text(
                  '${partLabel(key)} has its own colour (set in Parts)',
                  style: const TextStyle(fontSize: 12, color: Palette.muted),
                ),
              ),
              TextButton(
                onPressed: () => setState(
                  () => c.setPartStyle(
                    key,
                    c.partStyleOf(key).copyWith(colour: null),
                  ),
                ),
                child: const Text('Use kit colour'),
              ),
            ],
          ),
      Container(
        padding: const EdgeInsets.all(3),
        decoration: BoxDecoration(
          color: Palette.bg,
          borderRadius: BorderRadius.circular(24),
          border: Border.all(color: Palette.border),
        ),
        child: Row(
          children: [
            for (final (i, label) in const [
              'Primary',
              'Secondary',
              'Accent',
              'Pattern',
            ].indexed)
              Expanded(
                child: Semantics(
                  button: true,
                  selected: _slot == i,
                  child: GestureDetector(
                    key: ValueKey('colour-tab-$i'),
                    onTap: () => setState(() {
                      _slot = i;
                      _area = null;
                      _pictureTip = false;
                    }),
                    child: AnimatedContainer(
                      duration: const Duration(milliseconds: 180),
                      padding: const EdgeInsets.symmetric(vertical: 5),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(20),
                        border: Border.all(
                          color: _slot == i ? Palette.cyan : Colors.transparent,
                          width: 1.5,
                        ),
                        boxShadow: _slot == i
                            ? [
                                BoxShadow(
                                  color: Palette.cyan.withValues(alpha: .4),
                                  blurRadius: 10,
                                ),
                              ]
                            : null,
                        color: _slot == i ? const Color(0xff05202d) : null,
                      ),
                      child: Text(
                        label.toUpperCase(),
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontSize: 10.5,
                          letterSpacing: .8,
                          fontWeight: FontWeight.w700,
                          color: _slot == i ? Palette.cyan : Palette.muted,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
      if (_area != null)
        Padding(
          key: const ValueKey('colour-area'),
          padding: const EdgeInsets.only(top: 6),
          child: Text(
            '${_areas[_area]}: ${ProjectSync.hex(_current)}',
            style: const TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w700,
              color: Palette.cyan,
            ),
          ),
        ),
      if (_pictureTip)
        const Padding(
          key: ValueKey('colour-picture-tip'),
          padding: EdgeInsets.only(top: 6),
          child: Text(
            'Switch to Kit colours to recolour this pattern.',
            style: TextStyle(fontSize: 12, color: Palette.muted),
          ),
        ),
      if (_slot == 3 && _ownPatternParts.isNotEmpty)
        Padding(
          key: const ValueKey('colour-part-pattern-note'),
          padding: const EdgeInsets.only(top: 6),
          child: Text(
            '${_ownPatternParts.map((k) => partLabel(k)).join(', ')} '
            '${_ownPatternParts.length == 1 ? 'has its' : 'have their'} own '
            'pattern colour (Parts).',
            style: const TextStyle(fontSize: 12, color: Palette.muted),
          ),
        ),
      if (_hint)
        const Padding(
          key: ValueKey('colour-pick-hint'),
          padding: EdgeInsets.only(top: 6),
          child: Text(
            'Tip: tap the kit to pick a colour.',
            style: TextStyle(fontSize: 12, color: Palette.muted),
          ),
        ),
      const SizedBox(height: 8),
      ColorWheel(
        key: ValueKey('$_slot-$_area'),
        compact: true,
        color: _current,
        swatches: _swatches,
        onChanged: _change,
        onDone: (_) => _dragging = false,
        trailing: FilledButton(
          key: const ValueKey('colour-done'),
          onPressed: widget.onDone,
          style: FilledButton.styleFrom(
            backgroundColor: Palette.cyan,
            foregroundColor: Colors.black,
            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
            minimumSize: const Size(76, 34),
            padding: const EdgeInsets.symmetric(horizontal: 18),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(10),
            ),
          ),
          child: const Text(
            'Done',
            style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13),
          ),
        ),
      ),
      // Gradient & fabric opens under the wheel, below the panel's fold on a
      // phone: it scrolls itself into view.
      if (widget.more)
        _ShowInView(
          key: const ValueKey('colour-more-items'),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SectionLabel(isVarsity(c.garment) ? 'Material' : 'Fabric type'),
              // The 3D kit shows it (viewer -40); the varsity's Material
              // (client 2026-11-23): wool + leather, cotton or polyester,
              // kept in its fabric (ai_service.dart varsityMaterials).
              if (isVarsity(c.garment)) ...[
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final MapEntry(key: fabric, value: label)
                        in varsityMaterials.entries)
                      ActionChipPill(
                        label,
                        selected:
                            (varsityMaterials.containsKey(c.fabric)
                                ? c.fabric
                                : 'Standard') ==
                            fabric,
                        onTap: () => c.edit(() => c.fabric = fabric),
                      ),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  '${varsityMaterialNotes[c.fabric] ?? varsityMaterialNotes['Standard']} '
                  'Zoom in on the 3D jacket to see it up close.',
                  style: const TextStyle(color: Palette.muted, fontSize: 12),
                ),
              ] else ...[
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final fabric in designFabrics)
                      ActionChipPill(
                        fabric,
                        selected: c.fabric == fabric,
                        onTap: () => c.edit(() => c.fabric = fabric),
                      ),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  '${fabricNotes[c.fabric] ?? fabricNotes['Standard']} Zoom in '
                  'on the 3D kit to see it up close.',
                  style: const TextStyle(color: Palette.muted, fontSize: 12),
                ),
              ],
              if (_slot < 3) StudioGradientTool(c, slot: _slot),
            ],
          ),
        ),
    ],
  );
}

/// Scrolls its child into view in the tool panel when it first shows, and the
/// panel back to its top when it goes again (Gradient & fabric, then Less).
class _ShowInView extends StatefulWidget {
  const _ShowInView({super.key, required this.child});
  final Widget child;
  @override
  State<_ShowInView> createState() => _ShowInViewState();
}

class _ShowInViewState extends State<_ShowInView> {
  static const _move = Duration(milliseconds: 250);
  ScrollableState? _scrollable;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      _scrollable = Scrollable.maybeOf(context);
      Scrollable.ensureVisible(
        context,
        duration: _move,
        curve: Curves.easeOutCubic,
      );
    });
  }

  @override
  void dispose() {
    // After the frame that takes it out, when the panel is shorter again.
    final scrollable = _scrollable;
    if (scrollable != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!scrollable.mounted) return;
        final position = scrollable.position;
        if (position.hasPixels && position.pixels > 0) {
          position.animateTo(0, duration: _move, curve: Curves.easeOutCubic);
        }
      });
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}

class _LogosTool extends StatelessWidget {
  const _LogosTool(this.c, {required this.onUpload, required this.onSponsor});
  final AppController c;
  final VoidCallback onSponsor;
  final VoidCallback onUpload;
  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      const SectionLabel('Chest logo'),
      SizedBox(
        height: 74,
        child: ListView(
          scrollDirection: Axis.horizontal,
          children: [
            Padding(
              padding: const EdgeInsets.only(right: 10),
              child: SizedBox(
                width: 74,
                child: GlowCard(
                  radius: 10,
                  glow: false,
                  selected: c.logoImage == null,
                  onTap: () => c.edit(() => c.logoImage = null),
                  child: const Center(
                    child: Text(
                      '3D\ncrest',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 11, color: Palette.muted),
                    ),
                  ),
                ),
              ),
            ),
            for (final logo in c.logos.reversed)
              Padding(
                padding: const EdgeInsets.only(right: 10),
                child: SizedBox(
                  width: 74,
                  child: GlowCard(
                    radius: 10,
                    glow: false,
                    selected: identical(c.logoImage, logo),
                    onTap: () => c.edit(() => c.logoImage = logo),
                    child: artImage(bytes: logo, fit: BoxFit.contain),
                  ),
                ),
              ),
          ],
        ),
      ),
      const SizedBox(height: 12),
      SecondaryButton(
        label: 'UPLOAD LOGO',
        icon: Icons.upload_rounded,
        onPressed: onUpload,
      ),
      const SizedBox(height: 6),
      const Text(
        'PNG with a transparent background works best.',
        style: TextStyle(color: Palette.muted, fontSize: 11),
      ),
      const SectionLabel('Sponsor (front, below the wordmark)'),
      SizedBox(
        height: 74,
        child: ListView(
          scrollDirection: Axis.horizontal,
          children: [
            _sponsorTile(
              selected: c.sponsorImage == null,
              onTap: () => c.edit(() => c.sponsorImage = null),
              child: const Center(
                child: Text(
                  'None',
                  style: TextStyle(fontSize: 11, color: Palette.muted),
                ),
              ),
            ),
            for (final logo in c.logos.reversed)
              _sponsorTile(
                selected: identical(c.sponsorImage, logo),
                onTap: () => c.edit(() => c.sponsorImage = logo),
                child: artImage(bytes: logo, fit: BoxFit.contain),
              ),
          ],
        ),
      ),
      const SizedBox(height: 12),
      SecondaryButton(
        label: 'UPLOAD SPONSOR LOGO',
        icon: Icons.handshake_outlined,
        onPressed: onSponsor,
      ),
    ],
  );

  Widget _sponsorTile({
    required bool selected,
    required VoidCallback onTap,
    required Widget child,
  }) => Padding(
    padding: const EdgeInsets.only(right: 10),
    child: SizedBox(
      width: 74,
      child: GlowCard(
        radius: 10,
        glow: false,
        selected: selected,
        onTap: onTap,
        child: child,
      ),
    ),
  );
}

class _TextTool extends StatefulWidget {
  const _TextTool(this.c);
  final AppController c;
  @override
  State<_TextTool> createState() => _TextToolState();
}

class _TextToolState extends State<_TextTool> {
  late final _front = TextEditingController(text: widget.c.logoText);
  late final _name = TextEditingController(text: widget.c.backName);
  late final _number = TextEditingController(text: widget.c.number);
  bool _recorded = false;

  @override
  void initState() {
    super.initState();
    widget.c.addListener(_follow);
  }

  /// A word changed elsewhere (on the 3D kit, task 9.144, or by the AI) shows
  /// here, so typing in the tab never puts the old word back.
  void _follow() {
    void keep(TextEditingController box, String now) {
      if (box.text.toUpperCase() != now.toUpperCase()) box.text = now;
    }

    keep(_front, widget.c.logoText);
    keep(_name, widget.c.backName);
    keep(_number, widget.c.number);
  }

  /// One Undo step for the whole text session.
  void _set(VoidCallback change) {
    if (_recorded) {
      widget.c.update(change);
    } else {
      _recorded = true;
      widget.c.edit(change);
    }
  }

  @override
  void dispose() {
    widget.c.removeListener(_follow);
    _front.dispose();
    _name.dispose();
    _number.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      if (widget.c.pictureOnKit)
        const Padding(
          key: ValueKey('picture-text-hint'),
          padding: EdgeInsets.only(bottom: 10),
          child: Text(
            'Your design picture is on the kit. A team name, player name or '
            'number you type here is put on top of the picture: you can then '
            'move, restyle or remove it (clear the box to take it off). '
            'Lettering that is part of the picture itself cannot be changed.',
            style: TextStyle(fontSize: 12, height: 1.4, color: Palette.muted),
          ),
        ),
      const SectionLabel('Front wordmark'),
      TextField(
        controller: _front,
        maxLength: 12,
        textCapitalization: TextCapitalization.characters,
        onChanged: (v) => _set(() => widget.c.logoText = v.toUpperCase()),
      ),
      WordLookEditor(
        c: widget.c,
        markKey: 'top_wordmark',
        word: widget.c.logoText,
        title: 'Wordmark',
      ),
      const SectionLabel('Back name'),
      TextField(
        controller: _name,
        maxLength: 14,
        textCapitalization: TextCapitalization.characters,
        onChanged: (v) => _set(() => widget.c.backName = v.toUpperCase()),
      ),
      WordLookEditor(
        c: widget.c,
        markKey: 'top_name',
        word: widget.c.backName,
        title: 'Name',
      ),
      // Netball (as the website's Numbers panel): the playing position letters
      // (GS, WD...) in the number's place, front and back on the bibs.
      if (sportNamed(widget.c.sport)?.positions.isNotEmpty ?? false) ...[
        const SectionLabel('Position letters'),
        TextField(
          controller: _number,
          maxLength: 3,
          textCapitalization: TextCapitalization.characters,
          decoration: const InputDecoration(hintText: 'GS'),
          onChanged: (v) => _set(
            () => widget.c.number = v
                .replaceAll(RegExp('[^A-Za-z]'), '')
                .toUpperCase(),
          ),
        ),
      ] else ...[
        const SectionLabel('Number'),
        TextField(
          controller: _number,
          maxLength: 2,
          keyboardType: TextInputType.number,
          onChanged: (v) => _set(() => widget.c.number = v),
        ),
      ],
      WordLookEditor(
        c: widget.c,
        markKey: 'top_number',
        word: widget.c.number,
        title: 'Number',
      ),
    ],
  );
}

class _GarmentTool extends StatelessWidget {
  const _GarmentTool(this.c);
  final AppController c;

  /// The tile picture's track jacket comes with its pants (a tracksuit).
  static bool _suitTile(GarmentTile t) =>
      t.look != null &&
      (tileLook(t.look!)['zoneColors'] as Map?)?['pantsStripe'] != null;

  /// The list's items (client 2026-11-02: the garments follow the selected
  /// sport): the sport's Design Your Own tiles, in that order, with their
  /// pictures and names (COMING SOON ones greyed). No sport or a typed one
  /// ("Custom…") keeps every 3D garment. (name, art, soon, selected, onTap)
  List<(String, String, bool, bool, VoidCallback?)> _items() {
    final sport = sportNamed(c.sport);
    if (sport == null || sport.tiles.isEmpty) {
      return [
        for (final (n, a) in garmentTiles) ...[
          (
            n,
            a,
            false,
            c.garment == n && !(a == 'trackjacket' && isTracksuit(c)),
            () => GarmentScreen.switchTo(c, n, a),
          ),
          // Task 9.173: the tracksuit (jacket + pants) as its own item.
          if (a == 'trackjacket')
            (
              'Tracksuit',
              'tracksuit',
              false,
              isTracksuit(c),
              () => GarmentScreen.switchToSuit(c),
            ),
        ],
        for (final (n, a) in comingSoonGarments) (n, a, true, false, null),
      ];
    }
    final tiles = sport.tiles;
    final on =
        tiles
            .where(
              (t) =>
                  !t.soon &&
                  t.garment == c.garment &&
                  c.productName.isNotEmpty &&
                  t.name == c.productName,
            )
            .firstOrNull ??
        (c.productName.isNotEmpty
            ? null
            : tiles
                  .where(
                    (t) =>
                        !t.soon &&
                        t.garment == c.garment &&
                        (t.garment != 'Track jacket' ||
                            _suitTile(t) == isTracksuit(c)),
                  )
                  .firstOrNull);
    return [
      for (final t in tiles)
        (
          t.name,
          t.art,
          t.soon,
          identical(t, on),
          t.soon ? null : () => c.edit(() => GarmentScreen.choose(c, t)),
        ),
      // A kit on a garment none of the tiles has (an older project) still
      // shows what is on the 3D.
      if (on == null)
        (c.garmentLabel, garmentIds[c.garment] ?? 'jersey', false, true, null),
    ];
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      GridView.count(
        crossAxisCount: 3,
        shrinkWrap: true,
        physics: const NeverScrollableScrollPhysics(),
        // Task TL-1 (user 2026-11-05): the garments sit closer together on
        // phones (as the website's 3-across panel, gap 7px) so more fit.
        mainAxisSpacing: 6,
        crossAxisSpacing: 6,
        childAspectRatio: 1,
        children: [
          for (final (name, art, soon, selected, onTap) in _items())
            GlowCard(
              key: ValueKey('studio-garment-$name'),
              radius: 12,
              glow: false,
              selected: selected,
              onTap: soon
                  ? () => showToast(context, '$name: coming soon in 3D.')
                  : onTap ?? () {},
              child: Stack(
                fit: StackFit.expand,
                children: [
                  Opacity(
                    opacity: soon ? .45 : 1,
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(4, 3, 4, 21),
                      child: Image.asset(
                        'assets/images/showroom/garment-$art.webp',
                        fit: BoxFit.contain,
                        errorBuilder: (_, _, _) => Image.asset(
                          'assets/images/showroom/garment-jersey.webp',
                          fit: BoxFit.contain,
                        ),
                      ),
                    ),
                  ),
                  if (soon)
                    const Positioned(
                      top: 4,
                      right: 4,
                      child: Text(
                        'SOON',
                        style: TextStyle(fontSize: 8, letterSpacing: 1),
                      ),
                    ),
                  Align(
                    alignment: Alignment.bottomCenter,
                    child: Container(
                      width: double.infinity,
                      color: Colors.black54,
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Text(
                        name,
                        textAlign: TextAlign.center,
                        style: const TextStyle(fontSize: 10.5),
                      ),
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    ],
  );
}

/// 11 · Save project with a version number.
class SaveProjectScreen extends StatefulWidget {
  const SaveProjectScreen(this.c, {super.key});
  final AppController c;
  @override
  State<SaveProjectScreen> createState() => _SaveProjectScreenState();
}

class _SaveProjectScreenState extends State<SaveProjectScreen> {
  late final _name = TextEditingController(
    text: widget.c.projectName.isEmpty
        ? '${widget.c.sport} ${widget.c.garmentLabel}'
        : widget.c.projectName,
  );
  bool _done = false;
  bool _saving = false;

  AppController get c => widget.c;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final preview = c.mockupFront ?? c.renderFront;
    // The bubble look (user 2026-11-05).
    return BubblePage(
      c: c,
      title: ('Save project').toUpperCase(),
      compact: true,
      bubbleKey: const ValueKey('save-project-bubble'),
      leading: BubbleCornerPill(
        key: const ValueKey('save-project-bubble-back'),
        icon: Icons.arrow_back,
        label: 'Back',
        onTap: c.back,
      ),
      child: Column(
        children: [
          Expanded(
            child: LayoutBuilder(
              // The preview leaves room for the project name and its version
              // on the first view, above SAVE PROJECT (QA9: at 360 x 780 and
              // 390 x 844 the name sat behind the button).
              builder: (context, box) {
                final full = (box.maxWidth - 4) / 1.05;
                final double high = (box.maxHeight - 4 - 16 - 196).clamp(
                  120.0,
                  math.max(full, 120.0),
                );
                return ListView(
                  padding: const EdgeInsets.fromLTRB(2, 4, 2, 16),
                  children: [
                    Center(
                      child: SizedBox(
                        key: const ValueKey('save-project-preview'),
                        height: high,
                        width: high * 1.05,
                        child: GlowCard(
                          child: preview != null
                              ? artImage(bytes: preview, fit: BoxFit.cover)
                              : KitPreview(controller: c, height: 260),
                        ),
                      ),
                    ),
                    const SizedBox(height: 18),
                    const SectionLabel('Project name'),
                    TextField(
                      controller: _name,
                      enabled: !_done,
                      textCapitalization: TextCapitalization.words,
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 16,
                              vertical: 14,
                            ),
                            decoration: BoxDecoration(
                              color: Palette.surface,
                              borderRadius: BorderRadius.circular(13),
                              border: Border.all(color: Palette.border),
                            ),
                            child: ValueListenableBuilder(
                              valueListenable: _name,
                              builder: (_, name, _) => Text(
                                _done
                                    ? 'Version ${c.projects.first.version}'
                                    : 'Version ${c.versionFor(name.text)}',
                                style: const TextStyle(
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Icon(
                          _done
                              ? Icons.bookmark_rounded
                              : Icons.bookmark_border,
                          color: Palette.cyan,
                          size: 30,
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Text(
                      '${c.mode == 'AI' ? 'AI design' : 'Design Your Own'} · '
                      '${c.sport} · ${c.garmentLabel}',
                      style: const TextStyle(
                        color: Palette.muted,
                        fontSize: 12,
                      ),
                    ),
                  ],
                );
              },
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 4, 20, 20),
            child: _done
                ? Column(
                    children: [
                      // Kept on this device, but the account did not take it
                      // (QA10 2026-11-11: only a cloud mark said so).
                      if (c.saveNotice != null)
                        Padding(
                          key: const ValueKey('save-account-notice'),
                          padding: const EdgeInsets.only(bottom: 12),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Icon(
                                Icons.cloud_off_outlined,
                                color: Color(0xffffc36b),
                                size: 18,
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Text(
                                  c.saveNotice!,
                                  style: const TextStyle(
                                    color: Color(0xffffc36b),
                                    fontSize: 12,
                                    height: 1.35,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      GradientButton(
                        label: 'EXPORT DESIGN',
                        icon: Icons.ios_share_rounded,
                        onPressed: () => c.go(AppScreen.export),
                      ),
                      const SizedBox(height: 10),
                      SecondaryButton(
                        label: 'View My Projects',
                        icon: Icons.folder_open_outlined,
                        onPressed: () => c.go(AppScreen.projects),
                      ),
                    ],
                  )
                : Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (c.saveError != null)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 12),
                          child: Text(
                            c.saveError!,
                            style: const TextStyle(
                              color: Color(0xffff9b8d),
                              fontSize: 12,
                            ),
                          ),
                        ),
                      GradientButton(
                        label: _saving ? 'SAVING...' : 'SAVE PROJECT',
                        icon: Icons.bookmark_add_outlined,
                        onPressed: _saving
                            ? null
                            : () async {
                                setState(() => _saving = true);
                                final success = await c.saveProject(_name.text);
                                if (!mounted) return;
                                setState(() {
                                  _saving = false;
                                  _done = success;
                                });
                              },
                      ),
                      // 9.147: keep the saved project and start a new one.
                      if (c.selectedProject >= 0) ...[
                        const SizedBox(height: 10),
                        SecondaryButton(
                          label: 'SAVE AS NEW COPY',
                          icon: Icons.copy_rounded,
                          onPressed: _saving
                              ? null
                              : () async {
                                  setState(() => _saving = true);
                                  final success = await c.saveProject(
                                    _name.text,
                                    asCopy: true,
                                  );
                                  if (!mounted) return;
                                  setState(() {
                                    _saving = false;
                                    _done = success;
                                  });
                                },
                        ),
                        const SizedBox(height: 6),
                        const Text(
                          'A different name also saves a new project; the '
                          'saved one stays as it is.',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            color: Color(0xff8a9bb0),
                            fontSize: 11,
                          ),
                        ),
                      ],
                    ],
                  ),
          ),
        ],
      ),
    );
  }
}

/// 12 · Export / share in several formats.
class ExportScreen extends StatefulWidget {
  const ExportScreen(this.c, {super.key});
  final AppController c;
  @override
  State<ExportScreen> createState() => _ExportScreenState();
}

class _ExportScreenState extends State<ExportScreen> {
  ExportKind? _working;

  @override
  void initState() {
    super.initState();
    final c = widget.c;
    if (!c.turnVideoMade) return;
    c.turnVideoMade = false;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      showToast(
        context,
        c.studioTurnVideo != null
            ? 'Your 3D video is ready. Tap 3D Video to save it.'
            : 'The 3D video could not be made. Please try again.',
      );
    });
  }

  Future<void> _export(ExportKind kind) async {
    final c = widget.c;
    // The 3D view lives in the Studio: "3D Video" goes there to record one
    // turn and comes back here with it.
    if (kind == ExportKind.video &&
        c.studioTurnVideo == null &&
        c.show3d &&
        KitViewer3D.supported) {
      c.turnVideoWanted = true;
      c.go(AppScreen.studio);
      return;
    }
    final box = context.findRenderObject() as RenderBox?;
    final origin = box == null
        ? null
        : box.localToGlobal(Offset.zero) & box.size;
    setState(() => _working = kind);
    try {
      final status = await exportDesign(widget.c, kind, origin: origin);
      if (mounted) showToast(context, status);
    } on ExportException catch (e) {
      if (mounted) showToast(context, e.message);
    } on Exception catch (e) {
      if (mounted) showToast(context, 'Export failed: $e');
    } finally {
      if (mounted) setState(() => _working = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.c;
    final Uint8List? preview = c.mockupFront ?? c.renderFront;
    final rows = [
      (
        ExportKind.mockup,
        Icons.view_in_ar_outlined,
        '3D Mockup (PNG)',
        'High quality render',
      ),
      (
        ExportKind.video,
        Icons.videocam_outlined,
        '3D Video',
        'One full turn · WebM or MP4',
      ),
      (
        ExportKind.frontBack,
        Icons.flip_outlined,
        'Front & Back (PNG)',
        'Multiple angles',
      ),
      (
        ExportKind.hiRes,
        Icons.high_quality_outlined,
        'High Resolution (JPG)',
        'Print-quality image',
      ),
      (
        ExportKind.social,
        Icons.photo_size_select_large_outlined,
        'Social Media Image',
        'Square / Story / Post',
      ),
      (
        ExportKind.pdf,
        Icons.picture_as_pdf_outlined,
        'Design Sheet (PDF)',
        'Front & back views, colours and details',
      ),
      (
        ExportKind.pack,
        Icons.folder_zip_outlined,
        'Full Design Pack (ZIP)',
        'Everything + design brief',
      ),
    ];
    // The bubble look (user 2026-11-05).
    return BubblePage(
      c: c,
      title: ('Export design').toUpperCase(),
      compact: true,
      bubbleKey: const ValueKey('export-bubble'),
      leading: BubbleCornerPill(
        key: const ValueKey('export-bubble-back'),
        icon: Icons.arrow_back,
        label: 'Back',
        onTap: c.back,
      ),
      child: Column(
        children: [
          Expanded(
            child: ListView(
              padding: const EdgeInsets.fromLTRB(2, 4, 2, 16),
              children: [
                SizedBox(
                  height: 210,
                  child: GlowCard(
                    child: preview != null
                        ? artImage(bytes: preview, fit: BoxFit.contain)
                        : KitPreview(controller: c, height: 210),
                  ),
                ),
                const SizedBox(height: 16),
                for (final (kind, icon, title, sub) in rows)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 9),
                    child: SurfaceCard(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 12,
                      ),
                      onTap: _working == null ? () => _export(kind) : null,
                      child: Row(
                        children: [
                          Icon(icon, color: Palette.cyan, size: 24),
                          const SizedBox(width: 14),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  title,
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w600,
                                    fontSize: 13.5,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  sub,
                                  style: const TextStyle(
                                    color: Palette.muted,
                                    fontSize: 11,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          _working == kind
                              ? const SizedBox(
                                  width: 18,
                                  height: 18,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                  ),
                                )
                              : const Icon(
                                  Icons.chevron_right,
                                  color: Palette.muted,
                                ),
                        ],
                      ),
                    ),
                  ),
                Opacity(
                  opacity: .45,
                  child: SurfaceCard(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 12,
                    ),
                    child: const Row(
                      children: [
                        Icon(
                          Icons.architecture_outlined,
                          color: Palette.muted,
                          size: 24,
                        ),
                        SizedBox(width: 14),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Vector / Tech Pack (Future)',
                                style: TextStyle(
                                  fontWeight: FontWeight.w600,
                                  fontSize: 13.5,
                                ),
                              ),
                              SizedBox(height: 2),
                              Text(
                                'AI, SVG, PDF · coming soon',
                                style: TextStyle(
                                  color: Palette.muted,
                                  fontSize: 11,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
