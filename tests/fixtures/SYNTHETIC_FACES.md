# Synthetic face fixtures

The three `synthetic_face*.jpg` files were generated from a contact sheet of
two fictional adults. The generator used a text-only prompt with no reference
images. The two single portraits are crops from that sheet. The group fixture
contains the two portraits together.

The fixtures exercise the real detector, enrollment, matching, photo previews,
and the file-backed browser camera. Tests and smoke scripts use disposable
databases. The images provide software regression coverage with fixed input.
Checks on physical cameras and measurements of recognition accuracy require
their own validation.
