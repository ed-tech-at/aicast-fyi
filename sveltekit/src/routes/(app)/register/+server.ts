import { json } from '@sveltejs/kit';
// import { PrismaClient } from '@prisma/client';
// const prisma = new PrismaClient();
import { prisma } from '$lib/server/db'

import { register } from '$lib/server/pw.js';



export async function POST({ request, params }) {
  try {
      let { formData, action } = await request.json();

      if (action == "register") {

        return register(formData.email, formData.password);

      }
  } catch (error) {
      const message = error instanceof Error ? error.message : 'Unexpected registration error';
      return json({ success: false, error: message }, { status: 500 });
  }
}
