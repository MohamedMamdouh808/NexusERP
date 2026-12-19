import { Module } from '@nestjs/common';
import { ContactsModule } from '../contacts/contacts.module';
import { ProductsModule } from '../products/products.module';
import { InventoryModule } from '../inventory/inventory.module';
import { PurchasingModule } from '../purchasing/purchasing.module';
import { SalesModule } from '../sales/sales.module';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { AiProviderService } from './ai-provider.service';
import { AiToolsService } from './ai-tools.service';
import { AiActionsService } from './ai-actions.service';
import { AiV2Service } from './ai-v2.service';

@Module({
  imports: [
    ContactsModule,
    ProductsModule,
    InventoryModule,
    PurchasingModule,
    SalesModule,
  ],
  controllers: [AiController],
  providers: [AiService, AiProviderService, AiToolsService, AiActionsService, AiV2Service],
})
export class AiModule {}
