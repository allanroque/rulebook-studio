"""Source de replay do EDA Rulebook Studio (uso exclusivo em testes).

Entrega ao motor os eventos de um arquivo JSON, na ordem e com os intervalos
informados, e acrescenta o campo de instrumentação ``studio_seq``.
"""

import asyncio
import json
from typing import Any, Dict


async def main(queue: asyncio.Queue, args: Dict[str, Any]) -> None:
    with open(args["events_file"], encoding="utf-8") as handle:
        items = json.load(handle)
    for index, item in enumerate(items):
        await asyncio.sleep(float(item.get("delay", 0)))
        event = dict(item["event"])
        event["studio_seq"] = index
        await queue.put(event)
    await asyncio.sleep(float(args.get("drain", 1)))
