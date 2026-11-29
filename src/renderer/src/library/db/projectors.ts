export interface Lens {
  name: string
  min: number
  max: number
}

const lens = (name: string, min: number, max: number): Lens => ({ name, min, max })

export const PROJECTORS = [
  {
    id: 'pt-rz120', name: 'Panasonic PT-RZ120', widthPx: 1920, heightPx: 1200,
    source: 'https://bizpartner.panasonic.net/public/system/files/files/fields/field_file/psd/2022/07/09/rz120_manual_en_1657350470.094.pdf',
    lenses: [
      lens('ET-DLE060', 0.600, 0.802), lens('ET-DLE085', 0.783, 0.977),
      lens('ET-DLE105', 0.979, 1.32), lens('ET-DLE150', 1.30, 1.89),
      lens('ET-DLE170', 1.72, 2.41), lens('ET-DLE250', 2.27, 3.62),
      lens('ET-DLE350', 3.58, 5.45), lens('ET-DLE450', 5.36, 8.58)
    ]
  },
  {
    id: 'eb-pu2216b', name: 'Epson EB-PU2216B', widthPx: 1920, heightPx: 1200,
    source: 'https://epson.com/faq/SPT_V11HA67820~faq-0000875-ebpu2113_2220',
    lenses: [
      lens('ELPLU03S', 0.65, 0.78), lens('ELPLU04', 0.87, 1.06),
      lens('ELPLW08', 1, 1.4), lens('ELPLM15', 1.57, 2.56),
      lens('ELPLW06', 1.63, 2.22), lens('ELPLM10', 3.32, 5.06),
      lens('ELPLM11', 4.85, 7.38), lens('ELPLL08', 7.20, 10.12)
    ]
  }
]

const wuxga = (id: string, name: string, source: string, lenses: Lens[]) =>
  ({ id, name, widthPx: 1920, heightPx: 1200, source, lenses })

const panasonicSource = 'https://bizpartner.panasonic.net/public/system/files/files/fields/field_file/psd/2021/06/08/WEB_DPQP1335ZD_RZ990_EN_ZD_1623139639.6883.pdf'
const panasonicRz = [
  lens('ET-DLE060', 0.6, 0.801), lens('ET-DLE085', 0.782, 0.977),
  lens('ET-DLE105', 0.978, 1.32), lens('ET-DLE150', 1.30, 1.89), lens('ET-DLE170', 1.71, 2.41)
]
const epsonPu = PROJECTORS[1].lenses
const epsonSource = 'https://files.support.epson.com/pdf/specs/specifications_ebpu2220series_en_r103.pdf'
const barcoG = [
  lens('G Short Throw 0.65–0.75', 0.65, 0.75), lens('G Short Throw 0.75–0.95', 0.75, 0.95),
  lens('G 0.95–1.22', 0.95, 1.22), lens('G 1.22–1.53', 1.22, 1.53),
  lens('G 1.52–2.92', 1.52, 2.92), lens('G Ultra Long Zoom', 2.9, 5.5)
]
const christieLenses = [
  lens('140-144100', 0.65, 0.75), lens('140-115108', 1.02, 1.36),
  lens('140-109101', 1.2, 1.5), lens('140-110103', 1.5, 2),
  lens('140-111104', 2, 4), lens('140-116109', 4, 7.2), lens('140-145101', 7.2, 10.8)
]
const christieSource = 'https://www.christiedigital.com/globalassets/resources/public/020-103738-05-Christie-LIT-TECH-REF-HS-Series-4K-LTR.pdf'
const christie = (model: string) => ({
  id: 'christie-' + model.toLowerCase(), name: 'Christie ' + model,
  widthPx: 3840, heightPx: 2160, source: christieSource, lenses: christieLenses
})
const benqSource = 'https://esupportdownload.benq.com/esupport/PROJECTOR/UserManual/LU935ST/LU935ST_IG_EN_201123184503.pdf'
const optomaSource = 'https://state-of-mississippi.optomausa.com/pdf/Optoma%20MSEPL%20August%202024%20Pricelist%20-%20Projectors.pdf'

PROJECTORS.push(
  ...['PT-RZ990', 'PT-RZ890', 'PT-RZ790', 'PT-RZ690'].map((model) => wuxga(model.toLowerCase(), 'Panasonic ' + model, panasonicSource, panasonicRz)),
  ...['EB-PU2213B', 'EB-PU2113W', 'EB-PU2116W'].map((model) => wuxga(model.toLowerCase(), 'Epson ' + model, epsonSource, epsonPu)),
  wuxga('eb-pu2220b', 'Epson EB-PU2220B', epsonSource, epsonPu),
  wuxga('eb-pu2120w', 'Epson EB-PU2120W', epsonSource, epsonPu),
  ...['G62-W9', 'G62-W11', 'G62-W14'].map((model) => wuxga('barco-' + model.toLowerCase(), 'Barco ' + model,
    'https://www.barco.com/en/product/' + model.toLowerCase(), barcoG)),
  ...['4K13-HS', '4K13A-HS', '4K22-HS', '4K22A-HS'].map(christie),
  wuxga('lu935', 'BenQ LU935', benqSource, [lens('Built-in standard zoom', 1.36, 2.18)]),
  wuxga('lu935st', 'BenQ LU935ST', benqSource, [lens('Built-in short zoom', 0.81, 0.89)]),
  wuxga('zu920t', 'Optoma ZU920T', 'https://www.optomausa.com/product/proscene-zu920t', [lens('Built-in standard zoom', 1.25, 2)]),
  wuxga('zu920tst', 'Optoma ZU920TST', optomaSource, [lens('Built-in short zoom', 0.65, 0.75)]),
  wuxga('zu920tnl', 'Optoma ZU920TNL', 'https://www.optomausa.com/product/proscene-zu920tnl', [
    lens('BX-CTA17', 0.65, 0.75), lens('BX-CAA01', 0.95, 1.22),
    lens('BX-CAA06', 1.22, 1.52), lens('BX-CAA03', 1.52, 2.92), lens('BX-CTA13', 2.9, 5.5)
  ])
)
