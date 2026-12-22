import { Injectable } from '@angular/core';
import { PetService } from './pet.service';
import { BehaviorSubject } from 'rxjs';
import { Pet } from '../pet';

@Injectable({
  providedIn: 'root'
})
export class PetStreamService {
  public currentPetStream: BehaviorSubject<Pet> = new BehaviorSubject(
    new Pet()
  );
  /** Whether the most recent attempt to load the user's pet failed */
  public loadFailed$ = new BehaviorSubject(false);

  constructor(private petService: PetService) {}

  public async getUserPets(userId: string) {
    try {
      const pets = await this.petService.getUserPet(userId);
      this.loadFailed$.next(false);

      const pet = Array.isArray(pets) ? pets[0] : pets;
      if (pet) {
        this.currentPetStream.next(pet);
      } else {
        this.currentPetStream.next(new Pet());
      }
    } catch (error) {
      this.currentPetStream.next(new Pet());
      this.loadFailed$.next(true);
      console.error('PetStreamService: Error fetching pets', error);
      // Re-throw so LoginComponent knows it failed
      throw error;
    }
  }

  public async createUserPet(userId: string, pet: Pet) {
    const newPet = await this.petService.createPet(pet, userId);
    this.currentPetStream.next(newPet);
  }
}
