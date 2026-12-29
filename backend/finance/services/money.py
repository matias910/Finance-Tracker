from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal

ZERO = Decimal("0.00")
ONE = Decimal("1")
TWO_PLACES = Decimal("0.01")
ONE_PLACE = Decimal("0.1")
HUNDRED = Decimal("100")


def to_decimal(value: Decimal | int | str) -> Decimal:
    """Convert a non-float monetary value to an exact Decimal."""
    if isinstance(value, float):
        raise TypeError("Binary float is forbidden for monetary arithmetic; use Decimal or str.")
    if isinstance(value, Decimal):
        return value
    return Decimal(str(value))


def round_half_up(value: Decimal, places: int = 2) -> Decimal:
    """Round a Decimal to the specified number of decimal places using ROUND_HALF_UP."""
    if isinstance(value, float):
        raise TypeError("Binary float is forbidden for monetary arithmetic.")
    quantum = ONE if places == 0 else Decimal(f"1e-{places}")
    return value.quantize(quantum, rounding=ROUND_HALF_UP)


def round_cop_display(value: Decimal) -> Decimal:
    """Round a COP value to whole pesos (ROUND_HALF_UP) for display/comparison."""
    return round_half_up(value, places=0)
