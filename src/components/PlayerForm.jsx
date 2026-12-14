import { useState } from "react";

export default function PlayerForm({ onAddPlayer }) {
  const [name, setName] = useState("");
  const [marches, setMarches] = useState(1);
  const [troopsPerMarch, setTroopsPerMarch] = useState(1000);
  const [capacity, setCapacity] = useState(5000);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!name) return;
    onAddPlayer({ name, marches, troopsPerMarch, capacity });
    setName("");
    setMarches(1);
    setTroopsPerMarch(1000);
    setCapacity(5000);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white p-4 rounded-2xl shadow-md flex flex-col gap-3 w-full max-w-md"
    >
      <h2 className="text-xl font-bold text-center">Add Player</h2>

      <input
        type="text"
        placeholder="Player Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="border rounded-lg p-2"
      />

      <input
        type="number"
        placeholder="Marches"
        value={marches}
        onChange={(e) => setMarches(Number(e.target.value))}
        className="border rounded-lg p-2"
      />

      <input
        type="number"
        placeholder="Troops per March"
        value={troopsPerMarch}
        onChange={(e) => setTroopsPerMarch(Number(e.target.value))}
        className="border rounded-lg p-2"
      />

      <input
        type="number"
        placeholder="Reinforcement Capacity"
        value={capacity}
        onChange={(e) => setCapacity(Number(e.target.value))}
        className="border rounded-lg p-2"
      />

      <button
        type="submit"
        className="bg-blue-600 text-white font-semibold py-2 rounded-lg hover:bg-blue-700 transition"
      >
        Add Player
      </button>
    </form>
  );
}
