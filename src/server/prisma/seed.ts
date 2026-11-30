import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const rooms = [
    {
      name: 'General',
      description: 'Open conversation for everyone in the chat.',
    },
    {
      name: 'Random',
      description: 'Off-topic banter, memes, and casual hangouts.',
    },
  ];

  for (const room of rooms) {
    await prisma.room.upsert({
      where: { name: room.name },
      update: {},
      create: room,
    });
  }

  console.log('Seeded 2 default chat rooms: General, Random');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
