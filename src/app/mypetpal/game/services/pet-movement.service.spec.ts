import { PetMovementService } from './pet-movement.service';

describe('PetMovementService', () => {
  let service: PetMovementService;

  beforeEach(() => {
    service = new PetMovementService();
  });

  it('collides only with visible remote pets on the same floor', () => {
    const visiblePet: any = { x: 100, y: 100, visible: true };
    const hiddenPet: any = { x: 50, y: 50, visible: false };
    const remotePets = new Map<string, any>([
      ['2', visiblePet],
      ['3', hiddenPet]
    ]);

    expect(service.isCollidingWithRemotePets(100.5, 100.5, remotePets)).toBeTrue();
    expect(service.isCollidingWithRemotePets(50, 50, remotePets)).toBeFalse();
    expect(service.isCollidingWithRemotePets(120, 120, remotePets)).toBeFalse();
  });

  it('clamps zoom between minimum and maximum bounds', () => {
    expect(service.zoomOut(2)).toBe(2);
    expect(service.zoomIn(12)).toBe(12);
    expect(service.zoomIn(6)).toBe(6.5);
  });
});
