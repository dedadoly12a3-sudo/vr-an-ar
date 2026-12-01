import * as xb from 'xrblocks';

import {mountPhoneCastSender} from './cast/PhoneCastSender.ts';
import {HoloScreenStudio} from './scenes/HoloScreenStudio.ts';

function boot(): void {
  const params = new URLSearchParams(window.location.search);
  const castRoom = params.get('cast');

  // If opened on a phone via QR code (?cast=XXXX), launch the lightweight mobile screen caster
  if (castRoom && castRoom.trim().length > 0) {
    mountPhoneCastSender(castRoom.trim());
    return;
  }

  // Otherwise launch the full 4K XR Spatial Display & Camera Touch Studio
  const options = new xb.Options();
  options.setAppTitle('HoloScreen 4K XR');
  options.setAppDescription(
    '4K Virtual Display • Wireless Phone Screen Share • High-Precision Camera Hand Touch Sensors'
  );

  // Enable native WebXR hand tracking, gestures, reticles, transitions, and hardware composition layers
  options.enableHands();
  options.hands.visualization = false;
  options.enableGestures();
  options.enableReticles();
  options.enableLayers();
  options.enableXRTransitions();
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  options.setFramebufferScaleFactor(
    isMobile && window.devicePixelRatio > 2 ? 0.85 : 'native'
  );
  options.xrButton.showEnterSimulatorButton = true;

  xb.add(new HoloScreenStudio());
  void xb.init(options);
}

document.addEventListener('DOMContentLoaded', boot);
