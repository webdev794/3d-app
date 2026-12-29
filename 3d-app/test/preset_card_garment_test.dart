import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:three_deezi/widgets/preset_strip.dart' show PresetStrip;
import 'package:three_deezi/widgets/studio_tools.dart' show TeamPresets;

import 'studio_panel_test.dart' show closeApp, openStudio;

/// Client 29 Dec (presets-show-selected-garment.png): with the Netball dress
/// open, every 3DEEZI preset showed a T-shirt. A 3DEEZI preset shows the open
/// garment's own picture (assets/images/presets/kits/<model>_<id>.webp) and,
/// where a model has none (yet), the preset's colours: never the T-shirt.
void main() {
  final general = [
    for (final p
        in (jsonDecode(File('assets/presets.json').readAsStringSync()) as List)
            .cast<Map>())
      if (TeamPresets.general(p)) p,
  ];
  final ids = [for (final p in general) '${p['id']}'];
  bool tee(Widget w) =>
      w is Image &&
      w.image is AssetImage &&
      ids.any(
        (id) =>
            (w.image as AssetImage).assetName == 'assets/images/presets/$id.webp',
      );
  Color col(Object? v) =>
      Color(int.parse('ff${'$v'.replaceAll('#', '')}', radix: 16));
  // The preset's colours: its main and second colour, corner to corner.
  bool coloursOf(Widget w, Map p) {
    if (w is! DecoratedBox || w.decoration is! BoxDecoration) return false;
    final g = (w.decoration as BoxDecoration).gradient;
    final d = p['design'] as Map;
    return g is LinearGradient &&
        g.colors.length == 2 &&
        g.colors[0] == col(d['main']) &&
        g.colors[1] == col(d['secondary']);
  }

  Future<void> loaded(WidgetTester tester) async {
    // The pictures load (or fail) outside the fake clock.
    for (var i = 0; i < 4; i++) {
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 250)),
      );
      await tester.pump();
    }
  }

  // The PRESETS row over the 3D: the Netball dress's own presets come first,
  // the 3DEEZI ones after them (off screen until the row is scrolled).
  Future<void> toLast(WidgetTester tester) async {
    await tester.scrollUntilVisible(
      find.byKey(ValueKey('preset-strip-${ids.last}')),
      200,
      scrollable: find
          .descendant(
            of: find.byType(PresetStrip),
            matching: find.byType(Scrollable),
          )
          .first,
    );
    await tester.pump();
  }

  testWidgets('the Netball dress never shows the T-shirt pictures', (
    tester,
  ) async {
    SharedPreferences.setMockInitialValues({});
    final c = await openStudio(tester, 390, 844);
    c.edit(() {
      c.sport = 'Netball';
      c.garment = 'Netball dress';
      c.zoneColors = {};
    });
    await tester.pumpAndSettle();
    await toLast(tester);
    final colours = find.descendant(
      of: find.byKey(ValueKey('preset-strip-${ids.last}')),
      matching: find.byWidgetPredicate((w) => coloursOf(w, general.last)),
    );
    // Its own picture is asked for, with the preset's colours while it loads
    // ...
    expect(
      find.byKey(ValueKey('preset-picture-netball-dress_${ids.last}')),
      findsOneWidget,
    );
    expect(colours, findsOneWidget);
    await loaded(tester);
    // ... and, loaded or not, no card falls back to the T-shirt; where the
    // picture is not made (yet), the colours stay.
    expect(find.byWidgetPredicate(tee), findsNothing);
    if (!File(
      'assets/images/presets/kits/netball-dress_${ids.last}.webp',
    ).existsSync()) {
      expect(colours, findsOneWidget);
    }
    expect(tester.takeException(), isNull);
    await closeApp(tester, c);
  });
}
