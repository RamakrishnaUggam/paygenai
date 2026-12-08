from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from services.text_extraction import VALID_TIERS, extract_text  # noqa: E402


async def _run(file_path: Path, tier: str | None, output_format: str) -> None:
    result = await extract_text(
        file_path=file_path,
        tier=tier,
        output_format=output_format,
    )
    print(f"ocr_provider_used: {result.ocr_provider_used}")
    print(f"engine_detail:     {result.engine_detail}")
    print(f"tier_used:         {result.tier_used}")
    print("--- EXTRACTED OUTPUT ---")
    print(result.text)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Test PayGen AI LlamaParse v2 extraction (with safe local OCR fallback)."
    )
    parser.add_argument("file_path", help="Path to a local bill/receipt image or PDF")
    parser.add_argument(
        "--tier",
        choices=VALID_TIERS,
        default=None,
        help="LlamaParse tier (defaults to LLAMAPARSE_DEFAULT_TIER)",
    )
    parser.add_argument(
        "--format",
        choices=("markdown", "text"),
        default="markdown",
        help="Preferred output format (default: markdown)",
    )
    args = parser.parse_args()

    target = Path(args.file_path)
    if not target.exists():
        print(f"Error: file not found: {target}", file=sys.stderr)
        return 1

    asyncio.run(_run(target, args.tier, args.format))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
