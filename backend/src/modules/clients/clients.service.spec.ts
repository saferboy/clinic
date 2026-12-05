import { Test, TestingModule } from '@nestjs/testing';
import { ClientsService } from './clients.service';
import { PrismaService } from '../../prisma/prisma.service';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ClientGenderEnum } from './dto/create-client.dto';

describe('ClientsService', () => {
  let service: ClientsService;
  let prisma: any;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ClientsService,
        {
          provide: PrismaService,
          useValue: {
            client: {
              findFirst: jest.fn(),
              findUnique: jest.fn(),
              findMany: jest.fn(),
              create: jest.fn(),
              update: jest.fn(),
              count: jest.fn(),
            },
            clientGroup: { findUnique: jest.fn() },
            locRegion: { findUnique: jest.fn() },
            locDistrict: { findUnique: jest.fn() },
            source: { findUnique: jest.fn() },
            visit: { count: jest.fn(), aggregate: jest.fn(), findMany: jest.fn() },
            payment: { count: jest.fn(), aggregate: jest.fn(), findMany: jest.fn() },
            clientPaid: { aggregate: jest.fn() },
          },
        },
      ],
    }).compile();

    service = module.get<ClientsService>(ClientsService);
    prisma = module.get(PrismaService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('creates a client with a normalized phone', async () => {
      const dto = {
        full_name: 'John Doe',
        phone: '+998 90 123 45 67',
        gender: ClientGenderEnum.MALE,
        group_id: 1,
        source_id: 1,
      };

      prisma.client.findFirst.mockResolvedValue(null);
      prisma.clientGroup.findUnique.mockResolvedValue({ id: 1, deleted_at: null });
      prisma.source.findUnique.mockResolvedValue({ id: 1, deleted_at: null });
      prisma.client.create.mockImplementation(({ data }: any) => Promise.resolve({ id: 1, ...data }));

      const result = await service.create(dto, 7);

      expect(result.success).toBe(true);
      expect(result.data.full_name).toBe('John Doe');
      expect(result.data.phone).toBe('+998901234567');
      expect(prisma.client.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ phone: '+998901234567', registered_by: 7, balance: 0 }),
        }),
      );
    });

    it('throws ConflictException if phone already exists', async () => {
      prisma.client.findFirst.mockResolvedValue({ id: 1, phone: '+998901234567' });

      await expect(
        service.create({ full_name: 'John Doe', phone: '+998901234567', gender: ClientGenderEnum.MALE }, 1),
      ).rejects.toThrow(ConflictException);
    });

    it('throws BadRequestException for invalid phone format', async () => {
      await expect(
        service.create({ full_name: 'John Doe', phone: 'invalid', gender: ClientGenderEnum.MALE }, 1),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws NotFoundException for a deleted group', async () => {
      prisma.client.findFirst.mockResolvedValue(null);
      prisma.clientGroup.findUnique.mockResolvedValue({ id: 1, deleted_at: new Date() });

      await expect(
        service.create({ full_name: 'John Doe', phone: '+998901234567', gender: ClientGenderEnum.MALE, group_id: 1 }, 1),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('findMany', () => {
    it('returns paginated clients', async () => {
      prisma.client.findMany.mockResolvedValue([]);
      prisma.client.count.mockResolvedValue(0);

      const result = await service.findMany({ page: 1, limit: 10 });

      expect(result.data).toEqual([]);
      expect(result.pagination.total).toBe(0);
    });

    it('filters by partial phone digits', async () => {
      prisma.client.findMany.mockResolvedValue([]);
      prisma.client.count.mockResolvedValue(0);

      await service.findMany({ phone: '+998 90-123' });

      expect(prisma.client.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ phone: { contains: '99890123' } }),
        }),
      );
    });
  });

  describe('findOne', () => {
    it('returns a client by id', async () => {
      prisma.client.findUnique.mockResolvedValue({ id: 1, full_name: 'John Doe', deleted_at: null });

      const result = await service.findOne(1);

      expect(result.data.id).toBe(1);
      expect(result.data.full_name).toBe('John Doe');
    });

    it('throws NotFoundException for a missing or deleted client', async () => {
      prisma.client.findUnique.mockResolvedValue(null);
      await expect(service.findOne(1)).rejects.toThrow(NotFoundException);

      prisma.client.findUnique.mockResolvedValue({ id: 1, deleted_at: new Date() });
      await expect(service.findOne(1)).rejects.toThrow(NotFoundException);
    });
  });

  describe('update', () => {
    it('updates a client', async () => {
      const existing = { id: 1, full_name: 'John Doe', phone: '+998901234567', deleted_at: null };
      prisma.client.findFirst.mockResolvedValue(existing);
      prisma.client.update.mockImplementation(({ data }: any) => Promise.resolve({ ...existing, ...data }));

      const result = await service.update(1, { full_name: 'John Doe Updated' }, 1);

      expect(result.data.full_name).toBe('John Doe Updated');
      expect(prisma.client.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ modified_by: 1 }) }),
      );
    });

    it('clears date of birth when null is sent', async () => {
      prisma.client.findFirst.mockResolvedValue({ id: 1, phone: '+998901234567', deleted_at: null });
      prisma.client.update.mockResolvedValue({ id: 1 });

      await service.update(1, { date_of_birth: null } as any, 1);

      expect(prisma.client.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ date_of_birth: null }) }),
      );
    });

    it('throws ConflictException when the new phone belongs to another client', async () => {
      prisma.client.findFirst
        .mockResolvedValueOnce({ id: 1, phone: '+998901234567', deleted_at: null })
        .mockResolvedValueOnce({ id: 2, phone: '+998907654321' });

      await expect(service.update(1, { phone: '+998907654321' }, 1)).rejects.toThrow(ConflictException);
    });

    it('throws NotFoundException if client not found', async () => {
      prisma.client.findFirst.mockResolvedValue(null);

      await expect(service.update(1, {}, 1)).rejects.toThrow(NotFoundException);
    });
  });

  describe('remove', () => {
    const arrange = (openVisits: number, balance: number) => {
      prisma.client.findFirst.mockResolvedValue({ id: 1, deleted_at: null });
      prisma.visit.count.mockImplementation(({ where }: any) => Promise.resolve(where.status ? openVisits : 0));
      prisma.payment.count.mockResolvedValue(0);
      prisma.client.findUnique.mockResolvedValue({ balance });
      prisma.client.update.mockImplementation(({ data }: any) => Promise.resolve({ id: 1, ...data }));
    };

    it('soft deletes a client', async () => {
      arrange(0, 0);

      const result = await service.remove(1, 1);

      expect(result.data.status).toBe('INACTIVE');
      expect(result.data.deleted_at).toBeInstanceOf(Date);
    });

    it('refuses to delete a client with open visits', async () => {
      arrange(2, 0);
      await expect(service.remove(1, 1)).rejects.toThrow(BadRequestException);
    });

    it('refuses to delete a client with debt', async () => {
      arrange(0, -50000);
      await expect(service.remove(1, 1)).rejects.toThrow(BadRequestException);
    });
  });

  describe('getBalance', () => {
    it('balance = income + prepaid − refunds − billable charges', async () => {
      prisma.client.findFirst.mockResolvedValue({ id: 1, deleted_at: null });
      prisma.payment.aggregate.mockImplementation(({ where }: any) =>
        Promise.resolve(
          where.payment_type === 'INCOME'
            ? { _sum: { amount: 60000 }, _count: { id: 2 } }
            : { _sum: { amount: 10000 } },
        ),
      );
      prisma.clientPaid.aggregate.mockResolvedValue({ _sum: { amount: 50000 }, _count: { id: 1 } });
      prisma.visit.aggregate.mockResolvedValue({
        _sum: { total_amount: 200000, paid_amount: 50000, debt_amount: 150000 },
      });

      const result = await service.getBalance(1);

      // (60000 + 50000 − 10000) − 200000 = −100000 (qarz)
      expect(result.data.balance).toBe(-100000);
      expect(result.data.totalRefund).toBe(10000);
      expect(result.data.totalCharged).toBe(200000);
      // CANCELLED / NO_SHOW visitlar hisobga olinmaydi
      expect(prisma.visit.aggregate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ status: { notIn: ['CANCELLED', 'NO_SHOW'] } }),
        }),
      );
    });
  });
});
