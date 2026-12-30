import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:three_deezi/app.dart';
import 'package:three_deezi/app_controller.dart';
import 'package:three_deezi/widgets/flow_ui.dart';
import 'package:three_deezi/widgets/studio_tools.dart';

import 'features_test.dart' show FakeStore;
import 'flow_test.dart' show tapText;

/// Small phones (user 30 Dec, APP-SMALL-PHONE-PRESETS): on a 320 px phone the
/// preset cards stay inside the Preset designs sheet, and with large text
/// (1.5x) the Studio top bar shows "Save" in full. Checked at 320, 360 and
/// 390 px, with normal and large text.
void main() {
  setUpAll(() async {
    final body = FontLoader('Inter')
      ..addFont(rootBundle.load('assets/fonts/Inter.ttf'));
    final display = FontLoader('Rajdhani')
      ..addFont(rootBundle.load('assets/fonts/Rajdhani-SemiBold.ttf'))
      ..addFont(rootBundle.load('assets/fonts/Rajdhani-Bold.ttf'));
    await Future.wait([body.load(), display.load()]);
  });

  Future<void> settle(WidgetTester tester) async {
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 300)),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
    await tester.pump();
  }

  /// Layout faults (a part running past its box) while [body] runs; the
  /// test's own error handler is back before the test goes on.
  Future<List<String>> faultsOf(Future<void> Function() body) async {
    final faults = <String>[];
    final keep = FlutterError.onError;
    FlutterError.onError = (e) => faults.add(e.exceptionAsString());
    try {
      await body();
    } finally {
      FlutterError.onError = keep;
    }
    return faults;
  }

  /// The Studio on a phone [width] px wide with the text [scale].
  Future<AppController> openStudio(
    WidgetTester tester,
    double width,
    double scale,
  ) async {
    final c = AppController(store: FakeStore())..screen = AppScreen.home;
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = Size(width, 700);
    tester.platformDispatcher.textScaleFactorTestValue = scale;
    await tester.pumpWidget(ThreeDeeziApp(controller: c));
    await tester.pump(const Duration(milliseconds: 400));
    c.startDyo();
    c.go(AppScreen.studio);
    await tester.pump(const Duration(milliseconds: 400));
    return c;
  }

  Future<void> close(WidgetTester tester, AppController c) async {
    await tester.pumpWidget(const SizedBox());
    c.dispose();
    tester.platformDispatcher.clearTextScaleFactorTestValue();
    tester.view.reset();
  }

  // (One test for all sizes, and first: the bundled presets are read once
  // per test run, in the test that first opens the Studio.)
  testWidgets('every preset card keeps its words inside the card: 320, 360 '
      'and 390 px, normal and large text', (tester) async {
    for (final width in const [320.0, 360.0, 390.0]) {
      for (final scale in const [1.0, 1.5]) {
        final at = '$width px, text x$scale';
        late AppController c;
        // (The top bar is checked above: its faults are not this test's.)
        await faultsOf(() async => c = await openStudio(tester, width, scale));
        final cards = find.descendant(
          of: find.byType(StudioPresetsTool),
          matching: find.byType(GlowCard),
        );
        final faults = await faultsOf(() async {
          await tester.tap(find.byKey(const ValueKey('studio-more')));
          await settle(tester);
          await tapText(tester, 'Presets');
          // (the presets come from their file: wait for the cards)
          for (var i = 0; i < 40 && cards.evaluate().length < 10; i++) {
            await settle(tester);
          }
          await settle(tester);
        });
        expect(find.text('PRESET DESIGNS'), findsOneWidget, reason: at);
        expect(
          faults.where((f) => !f.contains('on the right')),
          isEmpty,
          reason: at,
        );
        // Every card in the sheet (laid out at once: the sheet scrolls as
        // one): its words end inside the card.
        expect(cards.evaluate().length, greaterThanOrEqualTo(10), reason: at);
        for (final card in cards.evaluate()) {
          final box = tester.getRect(find.byWidget(card.widget));
          final words = find.descendant(
            of: find.byWidget(card.widget),
            matching: find.byType(Text),
          );
          for (final w in words.evaluate()) {
            final r = tester.getRect(find.byWidget(w.widget));
            expect(
              r.bottom,
              lessThanOrEqualTo(box.bottom + .5),
              reason: '$at: ${(w.widget as Text).data} below its card',
            );
          }
        }
        await close(tester, c);
      }
    }
  });

  for (final width in const [320.0, 360.0, 390.0]) {
    for (final scale in const [1.0, 1.5]) {
      testWidgets('$width px, text x$scale: the top bar shows Save in full', (
        tester,
      ) async {
        late AppController c;
        final faults = await faultsOf(
          () async => c = await openStudio(tester, width, scale),
        );
        expect(faults, isEmpty);
        for (final label in ['Undo', 'Redo', 'Preview', 'Showcase', 'Save']) {
          final r = tester.getRect(find.text(label).first);
          expect(r.left, greaterThanOrEqualTo(0), reason: label);
          expect(r.right, lessThanOrEqualTo(width), reason: label);
        }
        expect(find.byTooltip('Back'), findsWidgets);
        await close(tester, c);
      });
    }
  }
}
