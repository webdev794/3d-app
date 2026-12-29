import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:three_deezi/app_controller.dart';
import 'package:three_deezi/widgets/flow_ui.dart';
import 'package:three_deezi/widgets/studio_tools.dart';

import 'features_test.dart' show FakeStore;

/// Preset designs (FIXER40 28 Dec, user: "Why this text going out?"): the
/// three tabs (All designs / My designs / Favourites) keep their words inside
/// their pills on a narrow phone and with a large system text size, as the
/// website's tabs now do.
void main() {
  Widget at(double width, double scale, Widget child) => MaterialApp(
    builder: (context, app) => MediaQuery(
      data: MediaQuery.of(
        context,
      ).copyWith(textScaler: TextScaler.linear(scale)),
      child: app!,
    ),
    home: Scaffold(
      body: Center(
        child: SizedBox(width: width, child: child),
      ),
    ),
  );

  // The Preset designs sheet is the phone's width less 20 px each side.
  for (final (width, scale) in const [
    (280.0, 1.3),
    (320.0, 1.3),
    (335.0, 2.0),
    (390.0, 1.0),
  ]) {
    testWidgets('the tabs stay inside their pills: $width px, text x$scale', (
      tester,
    ) async {
      final c = AppController(store: FakeStore());
      addTearDown(c.dispose);
      // (A preset card's own bottom overflow on a narrow phone is a separate,
      // known fault: only a sideways overflow, i.e. text past a pill, fails.)
      final errors = <String>[];
      final keep = FlutterError.onError;
      FlutterError.onError = (e) => errors.add(e.exceptionAsString());
      await tester.pumpWidget(
        at(width, scale, SingleChildScrollView(child: StudioPresetsTool(c))),
      );
      await tester.pump(const Duration(milliseconds: 50));
      FlutterError.onError = keep;
      expect(errors.where((e) => e.contains('on the right')), isEmpty);
      for (final label in ['All designs', 'My designs', 'Favourites']) {
        final text = tester.getRect(find.text(label));
        final pill = tester.getRect(
          find.ancestor(
            of: find.text(label),
            matching: find.byType(ActionChipPill),
          ),
        );
        // Clear of the round ends (the pill's side padding is 13 px).
        expect(text.left, greaterThanOrEqualTo(pill.left + 12), reason: label);
        expect(text.right, lessThanOrEqualTo(pill.right - 12), reason: label);
      }
    });
  }

  testWidgets('a pill only shrinks its label when asked', (tester) async {
    // Room for the pill's padding and a little text: the label is too long.
    await tester.pumpWidget(
      at(
        70,
        1.0,
        const ActionChipPill('My designs', onTap: null, shrink: true),
      ),
    );
    expect(tester.takeException(), isNull);
    final pill = tester.getRect(find.byType(ActionChipPill));
    expect(
      tester.getRect(find.text('My designs')).right,
      lessThanOrEqualTo(pill.right - 12),
    );
    // Every other pill is as before: its label keeps its size.
    await tester.pumpWidget(
      at(400, 1.0, const ActionChipPill('My designs', onTap: null)),
    );
    final plain = tester.getRect(find.text('My designs')).width;
    await tester.pumpWidget(
      at(
        400,
        1.0,
        const ActionChipPill('My designs', onTap: null, shrink: true),
      ),
    );
    expect(tester.getRect(find.text('My designs')).width, plain);
  });
}
