// Texts that are no brief's ID, for each place that must refuse them.

export const BAD_BRIEF_IDS: readonly string[] = [
	"",
	"AB",
	"x".repeat(65),
	"-ABC",
	".ABC",
	"_ABC",
	"AB 01",
	" ABC",
	"ABC/01",
	"ABC#01",
	"\u4f9d\u983c-01",
	"\uff21\uff22\uff23",
	"ABC\n01",
	"ABC\n",
];
