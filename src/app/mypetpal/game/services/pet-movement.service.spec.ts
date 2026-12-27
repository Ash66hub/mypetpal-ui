import { PetMovementService } from './pet-movement.service';

describe('PetMovementService.isMoveBlockedByDecor', () => {
  const chair = { name: 'chair' };
  const sofa = { name: 'sofa' };
  let service: PetMovementService;
  let collisions: Record<string, unknown[]>;

  const blocked = (fromX: number, toX: number) =>
    service.isMoveBlockedByDecor(fromX, 0, toX, 0, {} as any, {} as any, {} as any);

  beforeEach(() => {
    service = new PetMovementService({} as any);
    collisions = {};
    spyOn(service, 'findCollidingDecor').and.callFake(
      (x: number) => (collisions[x] ?? []) as any
    );
  });

  it('allows a move into open floor', () => {
    expect(blocked(0, 5)).toBeFalse();
  });

  it('blocks walking into decor from open floor', () => {
    collisions[5] = [chair];
    expect(blocked(0, 5)).toBeTrue();
  });

  it('lets a pet stuck in decor walk out of or through that decor', () => {
    collisions[0] = [chair];
    expect(blocked(0, 5)).toBeFalse();
    collisions[5] = [chair];
    expect(blocked(0, 5)).toBeFalse();
  });

  it('does not let a stuck pet walk into other decor', () => {
    collisions[0] = [chair];
    collisions[5] = [chair, sofa];
    expect(blocked(0, 5)).toBeTrue();
  });
});
