import { AppLanguage, Local3DPackId } from '../types/scene'

export function t(lang: AppLanguage, en: string, no: string): string {
  return lang === 'no' ? no : en
}

export function getPackLocalizedText(
  lang: AppLanguage,
  packId: Local3DPackId
): { title: string; description: string; statusNote?: string; stepLabel: string } {
  const isNo = lang === 'no'
  switch (packId) {
    case 'comfyui-core':
      return {
        stepLabel: isNo ? 'Motor' : 'Engine',
        title: isNo ? 'Lokal 3D-motor (ComfyUI Base)' : 'Local 3D Engine (ComfyUI Base)',
        description: isNo
          ? 'Bakgrunnsmotoren som kjører alle lokale AI-modeller på grafikkortet ditt (starter og stopper automatisk med appen).'
          : 'The background GPU engine that runs all local AI models (starts and stops automatically with the app).'
      }
    case 'mesh-trellis2':
      return {
        stepLabel: isNo ? 'Steg 2' : 'Step 2',
        title: isNo ? 'TRELLIS.2 (Alternativ Bilde → 3D)' : 'TRELLIS.2 (Alternative Image → 3D)',
        description: isNo
          ? 'Valgfri alternativ bilde-til-3D-modell (deler VAE med Pixal3D). Du kan trygt fjerne denne hvis du bare bruker Pixal3D (~6,1 GB spart).'
          : 'Optional alternative image-to-3D model (shares VAEs with Pixal3D). You can safely remove this if you only use Pixal3D (~6.1 GB saved).'
      }
    case 'img2d-birefnet':
      return {
        stepLabel: isNo ? 'Steg 1 & 2' : 'Step 1 & 2',
        title: isNo ? 'AI Bakgrunnsfjerning (BiRefNet)' : 'AI Background Removal (BiRefNet)',
        description: isNo
          ? 'Kutter ut karakterer, skygger og mellomrom mellom bein rent uten å spise opp blank rustning eller grå hud.'
          : 'Cleanly cuts out characters, shadows, and gaps between legs without eating shiny armor or gray skin.'
      }
    case 'img2d-zimage':
      return {
        stepLabel: isNo ? 'Steg 1' : 'Step 1',
        title: isNo ? '2D Konsept-generator (Z-Image-Turbo)' : '2D Concept Generator (Z-Image-Turbo)',
        description: isNo
          ? 'Valgfri. Genererer og redigerer 2D-bilder lokalt fra engelsk tekst. Hopp over denne hvis du importerer egne tegninger eller renders.'
          : 'Optional. Generates and edits 2D concept images locally from English text prompts. Skip if you import your own artwork or renders.'
      }
    case 'refiner-direct3dv3':
      return {
        stepLabel: isNo ? 'Steg 2' : 'Step 2',
        title: isNo ? 'Direct3D-V3 1.1 Detaljforfiner (INT8)' : 'Direct3D-V3 1.1 Geometry Refiner (INT8)',
        description: isNo
          ? 'Skarper opp ansikt, hår, spenner, belter og våpenkanter oppå TRELLIS.2 med innebygde ComfyUI-noder (ingen custom nodes!). Optimalisert INT8 for 12 GB VRAM.'
          : 'Sharpens faces, buckles, hair, straps, and weapon edges on top of TRELLIS.2 using native ComfyUI nodes (zero custom nodes needed). Optimized INT8 weights for 12 GB VRAM.'
      }
    case 'refiner-hi3d':
      return {
        stepLabel: isNo ? 'Steg 2/3' : 'Step 2/3',
        title: isNo ? 'Hi3D v1.0 Geometri-forfiner' : 'Hi3D v1.0 Geometry Refiner',
        description: isNo
          ? 'Skarper opp detaljer på eksisterende mesh i flere pass (Sparc3D). Krever custom nodes som ikke er installert ennå.'
          : 'Multi-pass Sparc3D refiner that sharpens fine geometry on a base mesh. Pending ComfyUI custom node integration.',
        statusNote: isNo ? 'Venter på custom nodes (Aero-Ex-ComfyUI-Hi3D)' : 'Pending custom nodes (Aero-Ex-ComfyUI-Hi3D)'
      }
    case 'mesh-pixal3d':
      return {
        stepLabel: isNo ? 'Steg 2' : 'Step 2',
        title: isNo ? 'Pixal3D – Piksel-justert 3D + PBR (Hovedmodell)' : 'Pixal3D – Pixel-Aligned 3D + PBR (Primary)',
        description: isNo
          ? 'Beste standardmodell: direkte piksel-til-3D-projeksjon for skarpt ansikt, øyne, skjegg og klær med full 2K/4K PBR-tekstur. Inkluderer delte TRELLIS.2 VAE-er (ingen custom nodes!).'
          : 'Best default image-to-3D model: explicit pixel-to-3D projection for crisp eyes, beard, face, and clothing with full 2K/4K PBR textures. Includes shared TRELLIS.2 VAEs (zero custom nodes!).'
      }
    case 'rig-mia':
      return {
        stepLabel: isNo ? 'Steg 4' : 'Step 4',
        title: isNo ? 'Auto-Rigging (MIA – Make It Animatable)' : 'Auto-Rigging (MIA – Make It Animatable)',
        description: isNo
          ? 'Legger automatisk skjelett og skin weights inni en karaktermodell. Ikke testet eller koblet opp ennå.'
          : 'Automatically adds a skeleton and skin weights inside a character mesh. Not tested or wired yet.',
        statusNote: isNo ? 'Kommer snart — venter på custom nodes & vekter' : 'Coming soon — pending custom nodes & weights'
      }
    case 'anim-hymotion':
      return {
        stepLabel: isNo ? 'Steg 5' : 'Step 5',
        title: isNo ? 'Tekst → Animasjon (HY-Motion 1.0 Lite)' : 'Text → Animation (HY-Motion 1.0 Lite)',
        description: isNo
          ? 'Lager gå-, idle- og angrepsanimasjoner fra enkel engelsk tekst. Ikke testet eller koblet opp ennå.'
          : 'Generates walk, idle, and attack animations from simple English text. Not tested or wired yet.',
        statusNote: isNo ? 'Kommer snart — venter på custom nodes & vekter' : 'Coming soon — pending custom nodes & weights'
      }
  }
}

export function getRequirementBadge(
  lang: AppLanguage,
  req: 'required' | 'recommended' | 'optional' | 'coming_soon'
): { label: string; className: string } {
  const isNo = lang === 'no'
  switch (req) {
    case 'required':
      return {
        label: isNo ? 'PÅKREVD' : 'REQUIRED',
        className: 'bg-rose-950/80 border-rose-600/70 text-rose-200'
      }
    case 'recommended':
      return {
        label: isNo ? 'ANBEFALT' : 'RECOMMENDED',
        className: 'bg-emerald-950/80 border-emerald-600/70 text-emerald-200'
      }
    case 'optional':
      return {
        label: isNo ? 'VALGFRI' : 'OPTIONAL',
        className: 'bg-sky-950/80 border-sky-600/70 text-sky-200'
      }
    case 'coming_soon':
      return {
        label: isNo ? 'KOMMER SNART' : 'COMING SOON',
        className: 'bg-amber-950/70 border-amber-700/60 text-amber-200'
      }
  }
}
