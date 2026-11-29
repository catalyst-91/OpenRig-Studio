export function checkAdvice(text: string) {
  if (/pan\/tilt|interfere with fixture/i.test(text)) return 'Check the manufacturer’s full moving envelope. Offset the stations or use separate truss lines where needed.'
  if (/no connected motors|unstable|require.*support|no aligned truss/i.test(text)) return 'Check the trim and pick locations. Compare the proposed spans, supports and loads with the truss manufacturer’s tables.'
  if (/no truss connection|no truss or hoist connection|no hoist or truss|no truss or motor/i.test(text)) return 'Snap the load to its approved support. For a floor-mounted item, place it on the stage or floor in the drawing.'
  if (/bending|deflection|shear|negative reaction/i.test(text)) return 'Review pick spacing and heavy point loads. Compare a shorter span or a revised load distribution against the manufacturer’s data.'
  if (/house point|roof point/i.test(text)) return 'Confirm height and allowable load against the venue’s current rigging plan.'
  if (/runs .*past the end|past channel 512|overlaps fixture/i.test(text)) return 'Check the fixture mode, then move the whole footprint to an available range in Patch & Power.'
  if (/unassigned in the power plan|not powered/i.test(text)) return 'Review the circuit rating and phase allocation. Split oversized loads only where the equipment supports separate circuits.'
  if (/throw range/i.test(text)) return 'Check lens compatibility at the measured throw, or change projector position and recalculate the image size.'
  return undefined
}
