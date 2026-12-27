import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { environment } from '../../../../../environments/environment';
import { Pet, RoomKey } from '../pet';
import { lastValueFrom } from 'rxjs';

@Injectable({
  providedIn: 'root'
})
export class PetService {
  private apiUrl = environment.apiUrl;

  constructor(private http: HttpClient) {}

  public async getUserPet(userId: string): Promise<Pet | null> {
    const identifier = userId || localStorage.getItem('id') || '';
    const useId = identifier.length > 0 && !/^\d+$/.test(identifier);
    const url = useId
      ? `${this.apiUrl}Pets?id=${identifier}`
      : `${this.apiUrl}Pets?userId=${identifier}`;

    try {
      const result = await lastValueFrom(this.http.get<Pet | Pet[]>(url));
      if (Array.isArray(result)) {
        if (result.length === 0) return null;
        // Prefer the pet with a Floor 2 room configured when duplicate pet rows exist.
        return result.find(p => !!p.selection?.floor2RoomKey) ?? result[0];
      }
      return result || null;
    } catch (error: any) {
      if (error && error.name === 'EmptyError') {
        return null;
      }
      console.error(`Error fetching pet for UserID: ${userId}`, error);
      throw error;
    }
  }

  public setFloor2Room(petId: string | number, roomKey: RoomKey): Promise<Pet> {
    return lastValueFrom(
      this.http.put<Pet>(`${this.apiUrl}Pets/${petId}/floor2-room`, { roomKey })
    );
  }

  public createPet(pet: Pet, userId: string): Promise<Pet> {
    const identifier = userId || localStorage.getItem('id') || '';
    const useId = identifier.length > 0 && !/^\d+$/.test(identifier);
    const url = useId
      ? `${this.apiUrl}Pets?id=${identifier}`
      : `${this.apiUrl}Pets?userId=${identifier}`;
    return lastValueFrom(this.http.post<Pet>(url, pet));
  }
}
