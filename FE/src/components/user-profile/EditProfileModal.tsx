"use client";
import React, { useState } from "react";
import { useSession } from "next-auth/react";
import { api, ApiError } from "@/lib/api";
import { Modal } from "../ui/modal";
import Button from "../ui/button/Button";
import Input from "../form/input/InputField";
import Label from "../form/Label";

// Dipisah dari modal supaya isian kembali ke data sesi setiap kali modal dibuka.
function EditProfileForm({ onClose }: { onClose: () => void }) {
  const { data: session, update } = useSession();
  const [name, setName] = useState(session?.user?.name ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Nama wajib diisi.");
      return;
    }
    setIsSaving(true);
    try {
      await api.patch("/me", { name });
      // Argumen wajib: tanpa data, update() hanya membaca sesi dan server tidak memuat ulang nama.
      await update({});
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Gagal menyimpan profil. Coba lagi.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form className="flex flex-col" onSubmit={handleSubmit}>
      <div className="px-2 pb-3">
        {error && (
          <div className="mb-5 rounded-lg bg-error-50 px-4 py-3 text-sm text-error-600 dark:bg-error-500/10 dark:text-error-400">
            {error}
          </div>
        )}
        <div className="grid grid-cols-1 gap-x-6 gap-y-5 lg:grid-cols-2">
          <div className="col-span-2 lg:col-span-1">
            <Label>Name</Label>
            <Input name="name" type="text" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="col-span-2 lg:col-span-1">
            <Label>Email Address</Label>
            <Input type="text" value={session?.user?.email ?? ""} disabled hint="Email dipakai untuk login dan tidak bisa diubah." />
          </div>
        </div>
      </div>
      <div className="flex items-center gap-3 px-2 mt-6 lg:justify-end">
        <Button size="sm" variant="outline" onClick={onClose}>
          Close
        </Button>
        <Button type="submit" size="sm" disabled={isSaving}>
          {isSaving ? "Menyimpan..." : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}

export default function EditProfileModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} className="max-w-[700px] m-4">
      <div className="no-scrollbar relative w-full max-w-[700px] overflow-y-auto rounded-3xl bg-white p-4 dark:bg-gray-900 lg:p-11">
        <div className="px-2 pr-14">
          <h4 className="mb-6 text-2xl font-semibold text-gray-800 dark:text-white/90">
            Edit Personal Information
          </h4>
        </div>
        <EditProfileForm onClose={onClose} />
      </div>
    </Modal>
  );
}
